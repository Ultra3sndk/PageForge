-- Save the active Word document to output path (file already opened via `open -a`).
-- Usage: osascript corpus-roundtrip.applescript <output.docx>
-- stdout: ok

on run argv
	if (count of argv) < 1 then error "usage: output.docx"
	set outputPath to item 1 of argv

	tell application "Microsoft Word"
		activate
		delay 1
		if (count of documents) < 1 then error "no active document"
		save as active document file name (POSIX file outputPath) file format format document
	end tell
	return "ok"
end run
