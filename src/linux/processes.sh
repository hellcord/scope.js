for entry in /proc/[0-9]*; do
  pid=${entry##*/}
  [ "$pid" = "$$" ] && continue
  read -r stat < "$entry/stat" || continue
  set -- ${stat##*) }
  [ "$4" = 0 ] && [ "${21}" = 0 ] && continue
  name=${stat#*(}
  name=${name%)*}
  uid=-
  while read -r key value rest; do
    if [ "$key" = Uid: ]; then uid=$value; break; fi
  done < "$entry/status"
  printf '%s %s %s %s %s %s\n' "$pid" "$uid" "$1" "${20}" "${22}" "$name"
done
