-- Open a PageForge docx in Word, verify it is readable (no repair dialog),
-- return page count, then close ONLY that document (never other docs, never killall).
-- Usage: osascript open-check.applescript <absolute-path.docx>
-- Stdout: ok|<pages>|<document-name>   OR   fail|<reason>

on run argv
	if (count of argv) < 1 then
		return "fail|usage: open-check.applescript <docx>"
	end if
	set inputPath to item 1 of argv
	set inputPOSIX to POSIX file inputPath
	set docName to do shell script "basename " & quoted form of inputPath

	tell application "Microsoft Word"
		activate
		-- Snapshot names already open so we never close them.
		set preexisting to {}
		try
			set preexisting to name of every document
		end try

		open inputPOSIX

		-- Wait briefly for load / possible repair sheet.
		delay 2.5

		set openedName to ""
		try
			set openedName to name of active document
		end try

		if openedName is "" then
			return "fail|no active document after open"
		end if

		-- Repair / recovery often yields a generic DocumentN or blocks stats.
		set pageCount to missing value
		try
			set pageCount to compute statistics of active document statistic statistic pages
		end try

		if pageCount is missing value then
			-- Close only the document we opened (by name), saving no.
			try
				close (every document whose name is openedName) saving no
			end try
			return "fail|missing value (probable repair dialog) name=" & openedName
		end if

		-- Close only our document — never `close every document`.
		try
			close (every document whose name is openedName) saving no
		end try

		return "ok|" & (pageCount as text) & "|" & openedName
	end tell
end run
