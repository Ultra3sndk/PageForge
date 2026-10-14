-- Page count for a docx. Caller must quit/kill Word afterwards.
-- Usage: osascript pagecount.applescript <file.docx>
-- stdout: pages=<n>

on run argv
	if (count of argv) < 1 then error "usage: file.docx"
	set inputPath to item 1 of argv

	tell application "Microsoft Word"
		activate
		open (POSIX file inputPath)
		delay 2
		if (count of documents) < 1 then error "Word did not open document"
		set theDoc to active document
		set pageCount to 1
		try
			set pageCount to compute statistics of range of content of theDoc statistic statistic pages
		end try
	end tell
	return "pages=" & pageCount
end run
