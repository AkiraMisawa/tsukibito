/** Programs that delete something, or change the computer and what runs on it */
const CHANGE = [
  ..."rm rmdir unlink shred truncate dd mkfs fdisk diskutil del erase rd remove-item clear-content format-volume".split(" "),
  ..."sudo doas su runas shutdown reboot halt kill pkill killall taskkill stop-process stop-computer restart-computer".split(" "),
  ..."systemctl service launchctl crontab schtasks reg netsh defaults security".split(" "),
];

/** Programs that send something to others, or change servers and accounts */
const SEND = [
  ..."ssh scp sftp rsync ftp telnet nc ncat socat mail mailx sendmail mutt msmtp send-mailmessage".split(" "),
  ..."gh glab aws az gcloud gsutil kubectl helm terraform tofu pulumi ansible ansible-playbook".split(" "),
  ..."psql mysql sqlplus sqlcmd bcp mongosh redis-cli".split(" "),
];

/** What makes other programs do the same */
const CHANGE_FORMS = [
  /\bgit\b[^|;&\n]*\s(clean|gc|filter-branch|filter-repo)\b/,
  /\bgit\b[^|;&\n]*\s(reset\s[^|;&\n]*--hard|branch\s[^|;&\n]*(-[a-z]*d|--delete)|stash\s+(drop|clear)|reflog\s+(expire|delete))\b/i,
  /\b(docker|podman|nerdctl)\b[^|;&\n]*\s(rm|rmi|prune|kill|stop|down)\b/,
  /\bfind\b[^|;&\n]*\s-delete\b/,
];
const SEND_FORMS = [
  /\bgit\b[^|;&\n]*\s(push|send-email)\b/,
  /\b(npm|pnpm|yarn|bun|cargo|poetry|uv|gem|twine|nuget|mvn|gradle|gradlew|vsce)\b[^|;&\n]*\s(publish|unpublish|deprecate|upload|push|deploy|release|yank|owner|token|login)\b/,
  /\b(docker|podman|nerdctl)\b[^|;&\n]*\s(push|login)\b/,
  // Requests that carry something out
  /\bcurl\b[^|;&\n]*\s(-[a-zA-Z]*[dFT]|--data[a-z-]*|--json|--form[a-z-]*|--upload-file|(-[a-zA-Z]*X\s*|--request[\s=])(?!GET\b|HEAD\b)\w)/,
  /\bwget\b[^|;&\n]*\s--(post|body|method)/,
  /\b(invoke-restmethod|invoke-webrequest|irm|iwr)\b[^|;\n]*\s-(method\s+(?!get\b)|body|infile)/i,
];
/** What comes from elsewhere runs at once */
const RUNS_INPUT = [/\|\s*(\S*\/)?(sh|bash|zsh|fish|python3?|node|perl|ruby|pwsh|powershell|iex|invoke-expression)\b/i];

/**
 * Whether a command holds something that usually can't be undone, wherever it stands. It can take a
 * harmless word for a program, and then the user is asked without need. It doesn't know everything,
 * so the judge looks at the rest.
 */
export function isFinal(command: string): boolean {
  return sendsOut(command) || holds(command, CHANGE, CHANGE_FORMS);
}

/** The part of it that a sandbox doesn't keep in once the command reaches a site */
export function sendsOut(command: string): boolean {
  return sends(command) || holds(command, [], RUNS_INPUT);
}

/** Whether it is a usual way to send something to others */
export function sends(command: string): boolean {
  return holds(command, SEND, SEND_FORMS);
}

function holds(command: string, programs: string[], forms: RegExp[]): boolean {
  const words = command.toLowerCase().split(/[\s;&|()<>{}"'`$=]+/);
  const names = words.map((word) => word.replace(/^.*[\\/]/, "").replace(/\.(exe|cmd|bat|ps1)$/, ""));
  const plain = command.replace(/\\\r?\n/g, " ").replace(/["'`\\]/g, "");
  return names.some((name) => programs.includes(name)) || forms.some((form) => form.test(plain));
}
