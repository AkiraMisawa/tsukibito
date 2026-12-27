# Repeats two tests side by side for eight minutes and shows what went on in those that failed.
mkdir -p "$RUNNER_TEMP/logs"
end=$(($(date +%s) + ${SECONDS_LONG:-480}))
repeat() {
  n=0
  while [ "$(date +%s)" -lt $end ]; do
    n=$((n + 1))
    export PROBE_LOG="$RUNNER_TEMP/logs/$1-$n.log"
    : > "$PROBE_LOG"
    if npx vitest run "$2" --project copilot -t "$3" --coverage.enabled=false > "$PROBE_LOG.out" 2>&1; then
      echo ok >> "$RUNNER_TEMP/logs/$1.ok"
      rm "$PROBE_LOG" "$PROBE_LOG.out"
    else
      echo failed >> "$RUNNER_TEMP/logs/$1.failed"
    fi
  done
}
repeat a test/projects.test.ts "question comes again" &
repeat b test/projects.test.ts "question comes again" &
repeat c test/projects.test.ts "question comes again" &
repeat e test/settings-page.test.ts "the editor opens at a setting" &
wait
cd "$RUNNER_TEMP/logs"
wc -l ./*.ok ./*.failed
for out in *.out; do
  [ -f "$out" ] || continue
  echo "=== $out"
  grep -aE "Error|expected|❯" "$out" | head -8
  cut -c1-400 "${out%.out}" | tail -400
done
