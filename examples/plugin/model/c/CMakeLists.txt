cmake_minimum_required(VERSION 3.16)
project(tosun_model_c C)

add_library(tosun_model_c SHARED src/plugin.c)
set_target_properties(tosun_model_c PROPERTIES
    OUTPUT_NAME "model-c"
    PREFIX ""
)
