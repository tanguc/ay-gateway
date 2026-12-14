cmake_minimum_required(VERSION 3.16)
project(ay_executor_c C)

add_library(ay_executor_c SHARED src/plugin.c)
set_target_properties(ay_executor_c PROPERTIES
    OUTPUT_NAME "executor-c"
    PREFIX ""
)
