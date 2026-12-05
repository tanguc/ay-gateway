cmake_minimum_required(VERSION 3.16)
project(tosun_request_normalizer_c C)

add_library(tosun_request_normalizer_c SHARED src/plugin.c)
set_target_properties(tosun_request_normalizer_c PROPERTIES
    OUTPUT_NAME "request-normalizer-c"
    PREFIX ""
)
