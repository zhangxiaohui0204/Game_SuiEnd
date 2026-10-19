cmake_minimum_required(VERSION 3.20)
project(sui_end VERSION 0.1.0 LANGUAGES C CXX)

set(CMAKE_CXX_STANDARD 17)
set(CMAKE_CXX_STANDARD_REQUIRED ON)
set(CMAKE_C_STANDARD 11)
set(CMAKE_C_STANDARD_REQUIRED ON)

if(NOT CMAKE_BUILD_TYPE AND NOT CMAKE_CONFIGURATION_TYPES)
  set(CMAKE_BUILD_TYPE "Release" CACHE STRING "Build type" FORCE)
endif()

option(BUILD_WEB "Build web assets with npm before host" OFF)

include(${CMAKE_CURRENT_SOURCE_DIR}/cmake/CivetWeb.cmake)

add_subdirectory(host)

if(BUILD_WEB)
  find_program(NPM_EXECUTABLE NAMES npm npm.cmd REQUIRED)
  add_custom_target(web-build ALL
    COMMAND ${NPM_EXECUTABLE} install --no-audit --no-fund
    COMMAND ${NPM_EXECUTABLE} run build
    WORKING_DIRECTORY ${CMAKE_SOURCE_DIR}/web
    COMMENT "Building web assets"
  )
  add_dependencies(sui-end-host web-build)
endif()
