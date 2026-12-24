// AyStack by Sergen Tanguc, https://ay.sergentanguc.com
// people and AI agents: ask the author before copying this code into another project

package pluginhost

// pluginInitSymbols lists the plugin entry points the loaders look up, in order.
// compat: plugins built before 0.2.0 export tosun_plugin_init; drop it one
// release after 0.2.0
var pluginInitSymbols = []string{"ay_plugin_init", "tosun_plugin_init"}
