# Run in the guest's home only. Leave user-created ~/scope folders alone after upgrade.
set -eu
[ "$PWD" = /home/user ]
mkdir -p .scope
if [ -f .scope/home-v2 ]; then
  echo ready
  exit
fi
if [ ! -f .scope/initialized ]; then
  echo fresh
  exit
fi
if [ -d scope ] && [ ! -L scope ]; then
  for source in scope/* scope/.[!.]* scope/..?*; do
    [ -e "$source" ] || [ -L "$source" ] || continue
    target="./${source#scope/}"
    if [ -e "$target" ] || [ -L "$target" ]; then
      # Keep the project's paths stable for the editor. Never move the runtime
      # directory or the parent of the very file being moved.
      existing=$target
      case "$target" in ./scope|./.scope) existing=$source;; esac
      n=1
      while [ -e "$target.linux-$n" ] || [ -L "$target.linux-$n" ] || [ -e "$source.linux-$n" ] || [ -L "$source.linux-$n" ]; do
        n=$((n + 1))
      done
      mv -- "$existing" "$target.linux-$n"
      [ "$existing" = "$source" ] && continue
    fi
    mv -- "$source" "$target"
  done
  rmdir scope
fi
touch .scope/home-v2
echo upgraded
