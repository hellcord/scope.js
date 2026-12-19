while read -r field value rest; do
  case "$field" in
    MemTotal:) total=$value ;;
    MemAvailable:) printf '%s %s\n' "$total" "$value"; break ;;
  esac
done < /proc/meminfo
