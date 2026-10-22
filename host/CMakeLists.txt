add_executable(sui-end-host
  src/main.cpp
  src/cli.cpp
  src/server.cpp
  src/static_files.cpp
  src/api.cpp
  src/saves.cpp
  src/platform.cpp
  src/log.cpp
)

target_include_directories(sui-end-host PRIVATE
  ${CMAKE_CURRENT_SOURCE_DIR}/src
  ${CMAKE_BINARY_DIR}/generated
)

target_link_libraries(sui-end-host PRIVATE civetweb)
target_compile_features(sui-end-host PRIVATE cxx_std_17)

if(WIN32)
  target_link_libraries(sui-end-host PRIVATE shell32)
endif()

set(GAME_VERSION "${PROJECT_VERSION}")
string(TIMESTAMP GAME_BUILD_DATE "%Y-%m-%d %H:%M:%S" UTC)
configure_file(
  ${CMAKE_CURRENT_SOURCE_DIR}/src/version.h.in
  ${CMAKE_BINARY_DIR}/generated/version.h
  @ONLY
)

if(MSVC)
  target_compile_options(sui-end-host PRIVATE /utf-8 /W4)
else()
  target_compile_options(sui-end-host PRIVATE -Wall -Wextra -Wpedantic)
endif()

add_custom_command(TARGET sui-end-host POST_BUILD
  COMMAND ${CMAKE_COMMAND} -E copy_directory
    "${CMAKE_SOURCE_DIR}/web/dist"
    "$<TARGET_FILE_DIR:sui-end-host>/web"
  COMMENT "Copying web/dist next to host"
)
