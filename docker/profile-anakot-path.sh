# shellcheck shell=sh
# Installed as /etc/profile.d/anakot.sh. Debian's /etc/profile resets PATH for
# every login shell (`bash -l`, `docker exec <c> bash -l`, ssh, the terminal
# tool's background `bash -lic`), dropping the image's ENV PATH dirs, so bare
# `anakot` exits 127 there. Put them back in the ENV PATH order; dirs a login
# PATH already lists keep their position.
__anakot_dirs="/opt/anakot/.venv/bin /opt/anakot/bin"
# The anakot user's ~/.local/bin (profile wrappers, pip --user, uv tool) lives on
# the anakot-writable data volume: only non-root shells get it, after the venv bin.
[ "$(/usr/bin/id -u)" = 0 ] || __anakot_dirs="/opt/data/.local/bin $__anakot_dirs"
for __anakot_p in $__anakot_dirs; do
    case ":$PATH:" in
        *":$__anakot_p:"*) ;;
        *) PATH="$__anakot_p:$PATH" ;;
    esac
done
unset __anakot_p __anakot_dirs
export PATH
