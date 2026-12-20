# Records docs/demo.gif for the README.
# Run from the repo root after `npm run build`:   vhs docs/demo.tape

Output docs/demo.gif

Set Shell "bash"
Set FontSize 18
Set Width 1300
Set Height 820
Set Padding 24
Set Theme "Catppuccin Mocha"
Set TypingSpeed 45ms
Set PlaybackSpeed 1.5

# Setup, not shown in the GIF
Hide
Type `rekh() { node "$PWD/../../dist/cli.js" "$@" --runner local -q; }`
Enter
Type "cd examples/pagination && clear"
Enter
Show

Type "# Same bug fix. Two test suites. Could an agent game them?"
Sleep 1.5s
Enter
Sleep 500ms

Type "rekh check strong/task.json"
Enter
Sleep 20s

Type "clear && rekh check weak/task.json"
Enter
Sleep 22s
