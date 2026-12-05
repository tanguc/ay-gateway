cmake_minimum_required(VERSION 3.16)
project(tosun_usage_c C)

add_library(tosun_usage_c SHARED src/plugin.c)
set_target_properties(tosun_usage_c PROPERTIES
    OUTPUT_NAME "usage-c"
    PREFIX ""
)
