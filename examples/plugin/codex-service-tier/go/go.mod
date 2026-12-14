module github.com/tanguc/ay-gateway/examples/plugin/codex-service-tier/go

go 1.26.10

require (
	github.com/MoeForge/moego v0.1.0-alpha.5
	github.com/tanguc/ay-gateway v0.0.0
	gopkg.in/yaml.v3 v3.0.1
)

replace github.com/tanguc/ay-gateway => ../../../..

replace github.com/MoeForge/moego => github.com/router-for-me/moego v0.1.3
