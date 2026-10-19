set(CIVETWEB_ARCHIVE "${CMAKE_SOURCE_DIR}/lib/civetweb-1.15.tar.gz")
set(CIVETWEB_DEPS "${CMAKE_BINARY_DIR}/_deps")
set(CIVETWEB_ROOT "${CIVETWEB_DEPS}/civetweb-1.15")

if(NOT EXISTS "${CIVETWEB_ARCHIVE}")
  message(FATAL_ERROR "CivetWeb archive not found: ${CIVETWEB_ARCHIVE}")
endif()

if(NOT EXISTS "${CIVETWEB_ROOT}/src/civetweb.c")
  message(STATUS "Extracting CivetWeb 1.15 ...")
  file(MAKE_DIRECTORY "${CIVETWEB_DEPS}")
  file(ARCHIVE_EXTRACT INPUT "${CIVETWEB_ARCHIVE}" DESTINATION "${CIVETWEB_DEPS}")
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
  target_compile_options(civetweb PRIVATE /W0)
else()
  target_link_libraries(civetweb PUBLIC Threads::Threads)
  target_compile_options(civetweb PRIVATE -w)
endif()
