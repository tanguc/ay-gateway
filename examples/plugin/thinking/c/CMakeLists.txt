cmake_minimum_required(VERSION 3.16)
project(tosun_thinking_c C)

add_library(tosun_thinking_c SHARED src/plugin.c)
set_target_properties(tosun_thinking_c PROPERTIES
    OUTPUT_NAME "thinking-c"
    PREFIX ""
)
