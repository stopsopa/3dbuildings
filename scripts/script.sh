#
# Logs every call of this script: when it was called, from what directory and with what arguments.
# Purpose: to see afterwards who passes what to this script, without watching its output.
#
# Each call creates one file:
#   var/script/YYYY-MM-DD_HH:MM:SS_call.sh
# Next calls within the same second get a number, so no call is lost:
#   var/script/YYYY-MM-DD_HH:MM:SS_call_2.sh
#
# The log is itself a shell script: details are in comments and the "cd ... && ..." line repeats the call
# (without its stdin).
# Arguments are shell-quoted, so spaces, empty values and new lines are visible.
#
# Stdin is dumped unchanged at the end of the log, between > and <. Sent but empty stdin gives ><.
# The script waits for the end of stdin, so a caller which keeps its pipe open blocks it.
#
# WARNING: arguments and stdin are stored in plain text, don't pass secrets.
#
# Usage, works from any directory:
#
#   /bin/bash scripts/script.sh
#     logs a call with "arguments: 0"
#
#   /bin/bash scripts/script.sh build "two words" ""
#     logs a call with "arguments: 3", each argument in separate line:
#       #   1: build
#       #   2: two\ words
#       #   3: ''
#
#   printf 'some text' | /bin/bash scripts/script.sh build
#     logs the call and its stdin:
#       # stdin: sent, content between > and <
#       >some text<
#

_SHELL="$(ps -p $$ -o comm=)"; # bash || sh || zsh
_SHELL="$(basename ${_SHELL//-/})"
case ${_SHELL} in
  zsh)
    _DIR="$( cd "$( dirname "${(%):-%x}" )" && pwd -P )"
    _0="$( basename "${(%):-%N}" )"
    _SCRIPT="${(%):-%N}"
    _BINARY="/bin/zsh"
    ;;
  sh)
    # be carefull this will not work when sourcing this file in sh shell
    # will though work when called /bin/sh my_script.sh from any shell
    _DIR="$( cd "$( dirname "${0}" )" && pwd -P )"
    _0="$( basename "${0}" )"
    _SCRIPT="${0}"
    _BINARY="/bin/sh"
    ;;
  *)
    _DIR="$( cd "$( dirname "${BASH_SOURCE[0]}" )" && pwd -P )"
    _0="$( basename "${BASH_SOURCE[0]}" )"
    _SCRIPT="${BASH_SOURCE[0]}"
    _BINARY="/bin/bash"
    ;;
esac
_PWD="$(pwd)"

_ROOT="$(cd "${_DIR}/.." && pwd)"

_LOG_DIR="${_ROOT}/var/script"

if ! mkdir -p "${_LOG_DIR}"; then
  echo "${0} error: can't create log directory _LOG_DIR=>${_LOG_DIR}<" >&2
  exit 1
fi

_DATE="$(date '+%Y-%m-%d_%H:%M:%S')"
_LOG_FILE="${_LOG_DIR}/${_DATE}_call.sh"
_N="1"

# noclobber reserves the file atomically, parallel calls never share one log
until (set -o noclobber; : > "${_LOG_FILE}") 2>/dev/null; do
  if [[ ! -e "${_LOG_FILE}" ]]; then
    echo "${0} error: can't create log file _LOG_FILE=>${_LOG_FILE}<" >&2
    exit 1
  fi
  _N="$((_N + 1))"
  _LOG_FILE="${_LOG_DIR}/${_DATE}_call_${_N}.sh"
done

{
  printf '# called:    %s\n' "${_DATE/_/ }"
  printf '# directory: %q\n' "${_PWD}"
  printf '# arguments: %s\n' "${#}"

  _I="0"
  for _ARG in "${@}"; do
    _I="$((_I + 1))"
    printf '#   %s: %q\n' "${_I}" "${_ARG}"
  done

  printf '\ncd %q && %s %q' "${_PWD}" "${_BINARY}" "${_DIR}/${_0}"
  for _ARG in "${@}"; do
    printf ' %q' "${_ARG}"
  done
  printf '\n'

  # pipe, file (also heredoc) or socket; terminal and /dev/null mean that nothing was sent
  if [[ -p /dev/stdin || -f /dev/stdin || -S /dev/stdin ]]; then
    # "exit" keeps the shell from executing the dump when the log is run
    printf '\nexit\n\n# stdin: sent, content between > and <\n>'
    cat
    printf '<\n'
  else
    printf '\n# stdin: not sent\n'
  fi
} > "${_LOG_FILE}"
