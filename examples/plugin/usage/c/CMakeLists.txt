cmake_minimum_required(VERSION 3.16)
project(ay_usage_c C)

add_library(ay_usage_c SHARED src/plugin.c)
set_target_properties(ay_usage_c PROPERTIES
    OUTPUT_NAME "usage-c"
    PREFIX ""
)
