module github.com/tanguc/ay-gateway/examples/plugin/request-lifecycle/go

go 1.26.10

require (
	github.com/tanguc/ay-gateway v0.0.0
	gopkg.in/yaml.v3 v3.0.1
)

require github.com/MoeForge/moego v0.1.0-alpha.5 // indirect

replace github.com/tanguc/ay-gateway => ../../../..
