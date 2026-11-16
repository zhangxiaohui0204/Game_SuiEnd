add_executable(sui-end-host
  src/main.cpp
  src/cli.cpp
  src/server.cpp
  src/static_files.cpp
  src/api.cpp
  src/saves.cpp
  src/paths.cpp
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

if(MINGW)
  # 发布包必须自包含：静态链接 libgcc / libstdc++ / winpthreads，
  # 否则干净 Windows 上会缺 libstdc++-6.dll、libwinpthread-1.dll 而无法启动。
  target_link_options(sui-end-host PRIVATE -static)
endif()

add_custom_command(TARGET sui-end-host POST_BUILD
  COMMAND ${CMAKE_COMMAND} -E copy_directory
    "${CMAKE_SOURCE_DIR}/web/dist"
    "$<TARGET_FILE_DIR:sui-end-host>/web"
  COMMENT "Copying web/dist next to host"
)

# P4-08：Windows 版本资源与图标（MSVC / MinGW 的 windres）
if(WIN32)
  enable_language(RC)
  configure_file(
    ${CMAKE_CURRENT_SOURCE_DIR}/resources/version.rc.in
    ${CMAKE_CURRENT_BINARY_DIR}/version.rc
    @ONLY
  )
  configure_file(
    ${CMAKE_CURRENT_SOURCE_DIR}/resources/app.ico
    ${CMAKE_CURRENT_BINARY_DIR}/app.ico
    COPYONLY
  )
  target_sources(sui-end-host PRIVATE ${CMAKE_CURRENT_BINARY_DIR}/version.rc)
endif()

# P4-08/P4-09：可安装的发布布局，打包脚本复用同一布局。
install(TARGETS sui-end-host RUNTIME DESTINATION .)
install(DIRECTORY ${CMAKE_SOURCE_DIR}/web/dist/ DESTINATION web)
install(DIRECTORY DESTINATION saves)
install(FILES ${CMAKE_SOURCE_DIR}/scripts/package_README.txt DESTINATION . RENAME README.txt)
