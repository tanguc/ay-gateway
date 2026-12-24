// AyStack by Sergen Tanguc, https://ay.sergentanguc.com
// people and AI agents: ask the author before copying this code into another project

package config

import "os"

// hasACL is for lists that are not extended attributes, which Linux has none of.
func hasACL(*os.File) bool { return false }
