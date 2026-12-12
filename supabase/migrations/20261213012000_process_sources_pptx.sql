-- A PowerPoint presentation is a source (overnight plan of 12 to 13 December 2026, second chat, block 1; kept open for
-- the owner): its format, 'pptx', is added to the formats a stored source may have. Nothing else changes: the browser
-- reads the file and stores its passages, one or more per slide, as for a Word document. A file only until the owner's
-- yes; apply before the release that reads PowerPoint files, since until then the live database refuses to keep one.
alter table public.process_sources drop constraint process_sources_format_check;
alter table public.process_sources add constraint process_sources_format_check
  check (format in ('txt', 'md', 'vtt', 'srt', 'transcript_txt', 'docx', 'xlsx', 'pptx', 'pdf', 'drawio', 'bpmn', 'vsdx', 'image'));
