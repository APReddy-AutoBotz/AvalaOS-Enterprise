-- A Visio flowchart is a source (overnight plan, round 2 of 10 to 11 December 2026, block 3): its format, 'vsdx',
-- is added to the formats a stored source may have. Nothing else changes: the browser reads the file and stores its
-- passages, as for a draw.io file. A file only until the owner's yes; apply before the release that reads Visio files,
-- since until then the live database refuses to keep a Visio source.
alter table public.process_sources drop constraint process_sources_format_check;
alter table public.process_sources add constraint process_sources_format_check
  check (format in ('txt', 'md', 'vtt', 'srt', 'transcript_txt', 'docx', 'xlsx', 'pdf', 'drawio', 'bpmn', 'vsdx', 'image'));
