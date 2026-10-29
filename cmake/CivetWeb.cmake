set(CIVETWEB_ARCHIVE "${CMAKE_SOURCE_DIR}/lib/civetweb-1.15.tar.gz")
set(CIVETWEB_DEPS "${CMAKE_BINARY_DIR}/_deps")
set(CIVETWEB_ROOT "${CIVETWEB_DEPS}/civetweb-1.15")

if(NOT EXISTS "${CIVETWEB_ARCHIVE}")
  message(FATAL_ERROR "CivetWeb archive not found: ${CIVETWEB_ARCHIVE}")
endif()

if(NOT EXISTS "${CIVETWEB_ROOT}/src/civetweb.c")
  message(STATUS "Extracting CivetWeb 1.15 ...")
  file(MAKE_DIRECTORY "${CIVETWEB_DEPS}")
  if(WIN32)
    # 该包含 test/nonlatin/这是中文示例文本.html。Windows 上 libarchive 按当前代码页
    # （常见 CP936）转换该路径会失败，file(ARCHIVE_EXTRACT) 于是整包报错退出；
    # 系统自带 bsdtar 只对这一个文件告警、其余正常解出，所以 Windows 统一走 tar。
    find_program(TAR_EXECUTABLE NAMES tar)
    if(NOT TAR_EXECUTABLE)
      message(FATAL_ERROR "解包 ${CIVETWEB_ARCHIVE} 需要 tar，但系统未找到")
    endif()
    execute_process(
      COMMAND "${TAR_EXECUTABLE}" -xzf "${CIVETWEB_ARCHIVE}" -C "${CIVETWEB_DEPS}"
      RESULT_VARIABLE _civet_tar_result
      OUTPUT_QUIET
      ERROR_QUIET
    )
    if(NOT EXISTS "${CIVETWEB_ROOT}/src/civetweb.c")
      message(FATAL_ERROR "tar 解包失败（返回 ${_civet_tar_result}），缺少 src/civetweb.c")
    endif()
  else()
    file(ARCHIVE_EXTRACT INPUT "${CIVETWEB_ARCHIVE}" DESTINATION "${CIVETWEB_DEPS}")
  endif()
endif()

find_package(Threads REQUIRED)

add_library(civetweb STATIC "${CIVETWEB_ROOT}/src/civetweb.c")
target_include_directories(civetweb PUBLIC "${CIVETWEB_ROOT}/include")
target_compile_definitions(civetweb PRIVATE
  NO_SSL
  NO_CGI
  USE_STACK_SIZE=102400
)

if(WIN32)
  target_link_libraries(civetweb PUBLIC ws2_32)
endif()

# 静音警告的开关按编译器分，不按平台分：Windows 上的 GCC(MinGW) 不认 MSVC 的 /W0。
if(MSVC)
  target_compile_options(civetweb PRIVATE /W0)
else()
  target_compile_options(civetweb PRIVATE -w)
endif()

if(NOT WIN32)
  target_link_libraries(civetweb PUBLIC Threads::Threads)
endif()
