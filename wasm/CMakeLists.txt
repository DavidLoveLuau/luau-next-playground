cmake_minimum_required(VERSION 3.21)
project(LuauNextPlayground LANGUAGES C CXX)

if(NOT EMSCRIPTEN OR NOT EXISTS "${LUAU_SOURCE_DIR}/Sources.cmake")
    message(FATAL_ERROR "Use Emscripten and set LUAU_SOURCE_DIR to the Luau-Next checkout.")
endif()

set(LUAU_BUILD_CLI OFF CACHE BOOL "" FORCE)
set(LUAU_BUILD_TESTS OFF CACHE BOOL "" FORCE)
set(LUAU_BUILD_WEB OFF CACHE BOOL "" FORCE)
add_compile_options(-fexceptions)
add_subdirectory("${LUAU_SOURCE_DIR}" luau EXCLUDE_FROM_ALL)

# Keep the fork's CodeGen assembly printer, without the native JIT and executable memory.
get_target_property(CODEGEN_SOURCES Luau.CodeGen SOURCES)
list(FILTER CODEGEN_SOURCES EXCLUDE REGEX "/(CodeAllocator|CodeBlockUnwind|CodeGen|CodeGenContext|SharedCodeAllocator|lcodegen)\\.cpp$")
list(TRANSFORM CODEGEN_SOURCES PREPEND "${LUAU_SOURCE_DIR}/")
set_target_properties(Luau.CodeGen PROPERTIES SOURCES "${CODEGEN_SOURCES}")

add_executable(luau_playground src/playground.cpp src/codegen_stubs.cpp src/browser_io.cpp)
target_compile_features(luau_playground PRIVATE cxx_std_17)
target_link_libraries(luau_playground PRIVATE Luau.Analysis Luau.CLI.lib Luau.CodeGen Luau.Compiler Luau.Require Luau.VM)
set_target_properties(luau_playground PROPERTIES OUTPUT_NAME luau SUFFIX ".js")
target_link_options(luau_playground PRIVATE
    -fexceptions
    -sEXPORT_ES6=1
    -sMODULARIZE=1
    -sENVIRONMENT=web,worker
    -sALLOW_MEMORY_GROWTH=1
    -sMAXIMUM_MEMORY=536870912
    -sSTACK_SIZE=2097152
    -sASYNCIFY=1
    -sASYNCIFY_STACK_SIZE=65536
    -sFILESYSTEM=0
    "-sEXPORTED_FUNCTIONS=['_malloc','_free']"
    "-sEXPORTED_RUNTIME_METHODS=['ccall']"
)
