-- An email saved as a file (.eml) is a source (overnight plan of 12 to 13 December 2026, second chat, block 4; kept open
-- for the owner): its format, 'eml', is added to the formats a stored source may have. Nothing else changes: the browser
-- reads the file and stores its passages, each naming its message of the thread, as for a Word document. It comes after
-- the PowerPoint migration, whose list it keeps. A file only until the owner's yes; apply before the release that reads
-- emails, since until then the live database refuses to keep one.
alter table public.process_sources drop constraint process_sources_format_check;
alter table public.process_sources add constraint process_sources_format_check
  check (format in ('txt', 'md', 'vtt', 'srt', 'transcript_txt', 'docx', 'xlsx', 'pptx', 'eml', 'pdf', 'drawio', 'bpmn', 'vsdx', 'image'));
