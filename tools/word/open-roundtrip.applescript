-- PageForge → Word → disk round-trip.
-- Usage: osascript open-roundtrip.applescript <input.docx> <output.docx>

on run argv
	if (count of argv) < 2 then error "usage: input.docx output.docx"
	set inputPath to item 1 of argv
	set outputPath to item 2 of argv
	set inputPOSIX to POSIX file inputPath
	set outputPOSIX to POSIX file outputPath

	tell application "Microsoft Word"
		activate
		open inputPOSIX
		set theDoc to active document
		save as theDoc file name outputPOSIX file format format document
		close theDoc saving no
	end tell
	return "ok"
end run
