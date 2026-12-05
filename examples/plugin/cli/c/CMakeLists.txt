cmake_minimum_required(VERSION 3.16)
project(tosun_cli_c C)

add_library(tosun_cli_c SHARED src/plugin.c)
set_target_properties(tosun_cli_c PROPERTIES
    OUTPUT_NAME "cli-c"
    PREFIX ""
)
