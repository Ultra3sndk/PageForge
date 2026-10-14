-- Word → PageForge: create a simple document and save as docx.
-- Usage: osascript word-write.applescript <output.docx> <text>

on run argv
	if (count of argv) < 2 then error "usage: output.docx text"
	set outputPath to item 1 of argv
	set bodyText to item 2 of argv
	set outputPOSIX to POSIX file outputPath

	tell application "Microsoft Word"
		activate
		set theDoc to make new document
		set content of text object of theDoc to bodyText
		save as theDoc file name outputPOSIX file format format document
		close theDoc saving no
	end tell
	return "ok"
end run
