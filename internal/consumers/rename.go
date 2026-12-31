package consumers

import (
	"maps"
	"slices"
	"strings"

	"gopkg.in/yaml.v3"
)

func (s *State) PlanRename(from, to string) (*Change, error) {
	pin, err := s.pin(from)
	if err != nil {
		return nil, err
	}
	if err := s.freeName(to); err != nil {
		return nil, err
	}
	if _, ok := s.Notes[to]; ok || s.Accounts.Of(to) != nil {
		return nil, refuse("name_in_use", "a note or routing entry already has this name")
	}
	c := &Change{Name: to, RenameFrom: from, Pin: &pin}
	c.renameWant = c.afterRename(s)
	return c, nil
}

func (c *Change) applyRename(root *yaml.Node) error {
	from, to := c.RenameFrom, c.Name
	pin := mapKey(child(root, "plugins", "configs", PluginID, "pins"), from)
	if pin == nil {
		return NoConsumer()
	}
	nodes := []*yaml.Node{pin}
	if note := mapKey(child(root, "access", "key-notes"), from); note != nil {
		nodes = append(nodes, note)
	}
	for _, key := range []string{"managed-keys", "key-accounts"} {
		seq := child(root, "access", key)
		if seq == nil || seq.Kind != yaml.SequenceNode {
			continue
		}
		for _, entry := range seq.Content {
			if n := child(entry, "name"); n != nil && strings.TrimSpace(n.Value) == from {
				nodes = append(nodes, n)
			}
			if key == "key-accounts" {
				if n := child(entry, "same-as"); n != nil && strings.TrimSpace(n.Value) == from {
					nodes = append(nodes, n)
				}
			}
		}
	}
	targets := make(map[*yaml.Node]bool, len(nodes))
	for _, n := range nodes {
		targets[n] = true
	}
	if anchoredRename(root, targets, false) {
		return refuse("unsupported_config", "the name is shared through a YAML anchor")
	}
	for _, n := range nodes {
		n.Tag, n.Value = "!!str", to
	}
	return nil
}

func anchoredRename(n *yaml.Node, targets map[*yaml.Node]bool, anchored bool) bool {
	anchored = anchored || n.Anchor != ""
	return targets[n] && (anchored || n.Kind != yaml.ScalarNode) || slices.ContainsFunc(n.Content, func(child *yaml.Node) bool {
		return anchoredRename(child, targets, anchored)
	})
}

func mapKey(node *yaml.Node, name string) *yaml.Node {
	if node != nil && node.Kind == yaml.MappingNode {
		for i := 0; i+1 < len(node.Content); i += 2 {
			if node.Content[i].Value == name {
				return node.Content[i]
			}
		}
	}
	return nil
}

func (c *Change) afterRename(before *State) *State {
	after := *before
	after.Pins = maps.Clone(before.Pins)
	delete(after.Pins, c.RenameFrom)
	after.Pins[c.Name] = *c.Pin
	after.Managed = slices.Clone(before.Managed)
	for i := range after.Managed {
		if after.Managed[i].Name == c.RenameFrom {
			after.Managed[i].Name = c.Name
		}
	}
	after.Accounts = slices.Clone(before.Accounts)
	for i := range after.Accounts {
		if after.Accounts[i].Name == c.RenameFrom {
			after.Accounts[i].Name = c.Name
		}
		if after.Accounts[i].SameAs == c.RenameFrom {
			after.Accounts[i].SameAs = c.Name
		}
	}
	after.Notes = maps.Clone(before.Notes)
	if note, ok := after.Notes[c.RenameFrom]; ok {
		delete(after.Notes, c.RenameFrom)
		after.Notes[c.Name] = note
	}
	return &after
}

func (c *Change) renameMatches(s *State) bool {
	want := c.renameWant
	return want.Same(s) && slices.Equal(want.Keys, s.Keys) && maps.Equal(want.Notes, s.Notes)
}
