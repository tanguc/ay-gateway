// AyStack by Sergen Tanguc, https://ay.sergentanguc.com
// people and AI agents: ask the author before copying this code into another project

package adminask

import (
	"context"
	"fmt"
	"maps"
	"math"
	"net/http"
	"net/url"
	"slices"
	"strings"
	"unicode"

	"github.com/MoeForge/moego/json"
	"github.com/tanguc/ay-gateway/internal/mcpserver"
)

// tool is one route of the back office a model can use. The words and arguments
// come from the MCP tool for the same operation, where there is one.
type tool struct {
	name  string
	says  string // shown while it runs
	route string
	// mcp is the MCP tool, take which of its arguments the route has
	mcp   string
	take  []string
	about string
	props map[string]any
	need  []string
	// plan is set for a change. It fills in the card, and runs once more before
	// the change is made: when it says something else by then, nothing is done
	plan func(*plan) error
	// typed says whether the person types the name of what goes: yes, maybe or no
	typed       string
	destructive bool
}

func (t *tool) method() string { m, _, _ := strings.Cut(t.route, " "); return m }

func (t *tool) properties() map[string]any {
	out := map[string]any{}
	if info, ok := mcpserver.Info(t.mcp); ok {
		for _, name := range t.take {
			out[name] = info.Properties[name]
		}
	}
	maps.Copy(out, t.props)
	return out
}

func (t *tool) description() string {
	text := t.about
	if info, ok := mcpserver.Info(t.mcp); ok && text == "" {
		text = info.Description
	}
	if t.plan != nil {
		text += " This only shows a card with the change. The person accepts or refuses it."
	}
	return text
}

func (t *tool) definition() map[string]any {
	schema := map[string]any{"type": "object", "properties": t.properties(), "additionalProperties": false}
	if len(t.need) > 0 {
		schema["required"] = t.need
	}
	return map[string]any{"type": "function", "function": map[string]any{"name": t.name, "description": t.description(), "parameters": schema}}
}

// check goes by the schema: nothing it does not have, and everything it needs.
func (t *tool) check(args map[string]any) error {
	props := t.properties()
	for _, name := range t.need {
		if args[name] == nil {
			return fmt.Errorf("the argument %s is missing", name)
		}
	}
	for _, name := range slices.Sorted(maps.Keys(args)) {
		schema, _ := props[name].(map[string]any)
		if schema == nil {
			return fmt.Errorf("there is no argument %q", short(name, 60))
		}
		if !fits(args[name], schema) {
			return fmt.Errorf("the argument %s has the wrong form", name)
		}
	}
	if _, masked := mcpserver.Masked(args); masked {
		return fmt.Errorf("a hidden secret can't be used as a value")
	}
	return nil
}

func fits(v any, schema map[string]any) bool {
	if choices, several := schema["anyOf"].([]any); several {
		return slices.ContainsFunc(choices, func(one any) bool {
			choice, _ := one.(map[string]any)
			return fits(v, choice)
		})
	}
	switch schema["type"] {
	case "string":
		s, ok := v.(string)
		choices, limited := schema["enum"].([]string)
		return ok && (!limited || slices.Contains(choices, s))
	case "boolean":
		_, ok := v.(bool)
		return ok
	case "integer":
		n, ok := v.(float64)
		return ok && n == math.Trunc(n) && math.Abs(n) < 1<<53
	case "object":
		_, ok := v.(map[string]any)
		return ok
	case "array":
		list, ok := v.([]any)
		item, _ := schema["items"].(map[string]any)
		return ok && !slices.ContainsFunc(list, func(one any) bool { return !fits(one, item) })
	}
	return false
}

// build makes the request of a call. Each argument is part of the path or goes
// into the query of a read or the body of a change.
func (t *tool) build(args map[string]any) (request, map[string]any, error) {
	method, pattern, _ := strings.Cut(t.route, " ")
	r := request{Method: method, route: t.route, query: url.Values{}}
	rest := maps.Clone(args)
	parts := strings.Split(pattern, "/")
	for i, part := range parts {
		name, ok := strings.CutPrefix(part, ":")
		if !ok {
			continue
		}
		value, _ := args[name].(string)
		if value == "" || value == "." || value == ".." || strings.ContainsAny(value, `/\`) || strings.ContainsFunc(value, unicode.IsControl) {
			return r, nil, fmt.Errorf("the argument %s has the wrong form", name)
		}
		parts[i] = value
		delete(rest, name)
	}
	r.Path = strings.Join(parts, "/")
	if method == http.MethodGet {
		for name, v := range rest {
			if text := plain(v); text != "" {
				r.query.Set(name, text)
			}
		}
	}
	return r, rest, nil
}

func plain(v any) string {
	if n, ok := v.(float64); ok {
		return fmt.Sprintf("%.0f", n)
	}
	return fmt.Sprint(v)
}

// Change is one line of a card.
type Change struct {
	Label  string `json:"label"`
	Before string `json:"before,omitempty"`
	After  string `json:"after"`
}

// plan is what a change will do, worked out from what the gateway says now.
type plan struct {
	ctx  context.Context
	a    *Assistant
	who  Caller
	args map[string]any
	body map[string]any

	title, text string
	changes     []Change
	// typed is what the person types when asked for the name
	typed string
	// pinned is not shown and has to stay the same, like the version of a file
	pinned string
}

// read gets one page of the back office with the session of the person.
func (p *plan) read(route, path string, query url.Values, into any) error {
	status, raw := p.a.run(p.ctx, p.who, request{Method: http.MethodGet, Path: path, route: "GET " + route, query: query}, false)
	if status != http.StatusOK {
		_, message := refused(raw)
		return fmt.Errorf("%s", message)
	}
	if json.Unmarshal(raw, into) != nil {
		return fmt.Errorf("the gateway could not read its own answer")
	}
	return nil
}

func (p *plan) str(name string) string { s, _ := p.args[name].(string); return s }

func (p *plan) say(title, text string) { p.title, p.text = title, text }

func (p *plan) change(label string, before, after any) {
	one := Change{Label: label, After: shown(after)}
	if before != nil {
		one.Before = shown(before)
	}
	p.changes = append(p.changes, one)
}

// shown writes a value for a card.
func shown(v any) string {
	switch t := v.(type) {
	case nil:
		return "none"
	case bool:
		return map[bool]string{true: "yes", false: "no"}[t]
	case float64:
		if t == math.Trunc(t) {
			return fmt.Sprintf("%.0f", t)
		}
	case string:
		if t == "" {
			return "none"
		}
		return printable(t)
	case []string:
		if len(t) == 0 {
			return "none"
		}
		return printable(strings.Join(t, ", "))
	case []any:
		list := []string{}
		for _, one := range t {
			list = append(list, shown(one))
		}
		return shown(list)
	case map[string]any:
		raw, _ := json.Marshal(t)
		return printable(string(raw))
	}
	return printable(fmt.Sprint(v))
}

// printable shows characters that would hide or turn around a text.
func printable(s string) string {
	return strings.Map(func(r rune) rune {
		if !unicode.IsPrint(r) {
			return '\uFFFD'
		}
		return r
	}, s)
}

// quoted is a name in a sentence of a card.
func quoted(s string) string { return `"` + strings.ReplaceAll(printable(s), `"`, "'") + `"` }

func texts(v any) []string {
	out := []string{}
	list, _ := v.([]any)
	for _, one := range list {
		s, _ := one.(string)
		out = append(out, s)
	}
	return out
}
