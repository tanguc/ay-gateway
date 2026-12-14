cmake_minimum_required(VERSION 3.16)
project(ay_thinking_c C)

add_library(ay_thinking_c SHARED src/plugin.c)
set_target_properties(ay_thinking_c PROPERTIES
    OUTPUT_NAME "thinking-c"
    PREFIX ""
)
