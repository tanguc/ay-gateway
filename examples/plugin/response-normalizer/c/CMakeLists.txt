cmake_minimum_required(VERSION 3.16)
project(tosun_response_normalizer_c C)

add_library(tosun_response_normalizer_c SHARED src/plugin.c)
set_target_properties(tosun_response_normalizer_c PROPERTIES
    OUTPUT_NAME "response-normalizer-c"
    PREFIX ""
)
