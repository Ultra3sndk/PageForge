-- Open a PageForge docx in Word, verify it is readable (no repair dialog),
-- return page count, then close ONLY that document (never other docs, never killall).
-- Usage: osascript open-check.applescript <absolute-path.docx>
-- Stdout: ok|<pages>|<document-name>   OR   fail|<reason>
--
-- Safety: never `close every document`; never quit Word if other docs are open;
-- never killall. Only closes the document whose name matches the opened file.

on run argv
	if (count of argv) < 1 then
		return "fail|usage: open-check.applescript <docx>"
	end if
	set inputPath to item 1 of argv
	set inputPOSIX to POSIX file inputPath
	set expectedName to do shell script "basename " & quoted form of inputPath

	tell application "Microsoft Word"
		-- Snapshot preexisting document names (never close these).
		set preexisting to {}
		try
			set preexisting to name of every document
		on error
			-- Word may be stuck behind a modal from a prior session.
			return "fail|Word not responding to document enumeration (probable modal dialog from another document)"
		end try

		activate
		open inputPOSIX
		delay 2.5

		set openedName to ""
		try
			set openedName to name of active document
		end try

		if openedName is "" then
			return "fail|no active document after open"
		end if

		-- Must be OUR file, not a leftover DocumentN / other doc.
		if openedName is not equal to expectedName then
			-- Do not close the unexpected document — it may be the user's.
			return "fail|active document is " & openedName & " (expected " & expectedName & ") — refuse to touch it"
		end if

		set pageCount to missing value
		try
			set pageCount to compute statistics of active document statistic statistic pages
		end try

		if pageCount is missing value then
			-- Close only our document by exact name.
			try
				close (every document whose name is expectedName) saving no
			end try
			return "fail|missing value (probable repair dialog) name=" & openedName
		end if

		-- Close only our document — never every document, never quit Word.
		try
			close (every document whose name is expectedName) saving no
		end try

		return "ok|" & (pageCount as text) & "|" & openedName
	end tell
end run
