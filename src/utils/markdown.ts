export type InlineSegmentType = 'text' | 'bold' | 'italic' | 'code';

export interface InlineSegment {
  type: InlineSegmentType;
  text: string;
}

export type MarkdownBlock =
  | {
      type: 'paragraph';
      inline: InlineSegment[];
      key: string;
    }
  | {
      type: 'heading';
      level: 1 | 2 | 3;
      inline: InlineSegment[];
      key: string;
    }
  | {
      type: 'bullets';
      items: InlineSegment[][];
      key: string;
    }
  | {
      type: 'ordered';
      items: { marker: string; inline: InlineSegment[] }[];
      key: string;
    }
  | {
      type: 'quote';
      inline: InlineSegment[];
      key: string;
    }
  | {
      type: 'code';
      language: string | null;
      code: string;
      key: string;
    }
  | {
      type: 'table';
      headers: InlineSegment[][];
      rows: InlineSegment[][][];
      key: string;
    };

const BULLET_PATTERN = /^[-*]\s+(.*)$/;
const ORDERED_PATTERN = /^(\d+)[.)]\s+(.*)$/;
const HEADING_PATTERN = /^(#{1,3})\s+(.*)$/;
const QUOTE_PATTERN = /^>\s?(.*)$/;
const TABLE_SEPARATOR_PATTERN =
  /^\s*\|?(?:\s*:?-{2,}:?\s*\|)+\s*(?:\s*:?-{2,}:?\s*)?\|?\s*$/;
const INLINE_PATTERN = /(\*\*[^*]+\*\*|`[^`]+`|\*[^*]+\*|_[^_]+_)/g;

function splitTableRow(line: string): string[] {
  const trimmed = line.trim();
  const stripped = trimmed.replace(/^\|/, '').replace(/\|$/, '');
  return stripped.split('|').map((cell) => cell.trim());
}

function isTableStart(lines: readonly string[], index: number): boolean {
  const current = lines[index] ?? '';
  const next = lines[index + 1] ?? '';
  return (
    current.includes('|') &&
    index + 1 < lines.length &&
    TABLE_SEPARATOR_PATTERN.test(next)
  );
}

function parseInline(source: string): InlineSegment[] {
  const segments: InlineSegment[] = [];
  let lastIndex = 0;

  for (const match of source.matchAll(INLINE_PATTERN)) {
    const index = match.index ?? 0;
    if (index > lastIndex) {
      segments.push({ type: 'text', text: source.slice(lastIndex, index) });
    }

    const matchedText = match[0];
    if (matchedText.startsWith('**')) {
      segments.push({ type: 'bold', text: matchedText.slice(2, -2) });
    } else if (matchedText.startsWith('`')) {
      segments.push({ type: 'code', text: matchedText.slice(1, -1) });
    } else {
      segments.push({ type: 'italic', text: matchedText.slice(1, -1) });
    }
    lastIndex = index + matchedText.length;
  }

  if (lastIndex < source.length) {
    segments.push({ type: 'text', text: source.slice(lastIndex) });
  }

  return segments.length > 0 ? segments : [{ type: 'text', text: '' }];
}

function isSpecialLine(line: string): boolean {
  return (
    line.trim().length === 0 ||
    line.startsWith('```') ||
    HEADING_PATTERN.test(line) ||
    BULLET_PATTERN.test(line) ||
    ORDERED_PATTERN.test(line) ||
    QUOTE_PATTERN.test(line)
  );
}

/**
 * 轻量 Markdown 解析器：支持标题、段落、无序/有序列表、引用和围栏代码块。
 * 不引入第三方渲染依赖，满足 T1.3 的消息展示需求。
 */
export function parseMarkdown(source: string): MarkdownBlock[] {
  const lines = source.replace(/\r\n/g, '\n').split('\n');
  const blocks: MarkdownBlock[] = [];
  let index = 0;

  while (index < lines.length) {
    const line = lines[index] ?? '';

    if (line.trim().length === 0) {
      index += 1;
      continue;
    }

    if (line.startsWith('```')) {
      const language = line.slice(3).trim() || null;
      const codeLines: string[] = [];
      index += 1;
      while (index < lines.length && !(lines[index] ?? '').startsWith('```')) {
        codeLines.push(lines[index] ?? '');
        index += 1;
      }
      if (index < lines.length) {
        index += 1;
      }
      blocks.push({
        type: 'code',
        language,
        code: codeLines.join('\n'),
        key: `code-${blocks.length}`,
      });
      continue;
    }

    const heading = HEADING_PATTERN.exec(line);
    if (heading !== null) {
      const level = Math.min(3, heading[1]?.length ?? 1) as 1 | 2 | 3;
      blocks.push({
        type: 'heading',
        level,
        inline: parseInline(heading[2] ?? ''),
        key: `heading-${blocks.length}`,
      });
      index += 1;
      continue;
    }

    if (BULLET_PATTERN.test(line)) {
      const items: InlineSegment[][] = [];
      while (index < lines.length) {
        const bullet = BULLET_PATTERN.exec(lines[index] ?? '');
        if (bullet === null) {
          break;
        }
        items.push(parseInline(bullet[1] ?? ''));
        index += 1;
      }
      blocks.push({
        type: 'bullets',
        items,
        key: `bullets-${blocks.length}`,
      });
      continue;
    }

    if (ORDERED_PATTERN.test(line)) {
      const items: { marker: string; inline: InlineSegment[] }[] = [];
      while (index < lines.length) {
        const ordered = ORDERED_PATTERN.exec(lines[index] ?? '');
        if (ordered === null) {
          break;
        }
        items.push({
          marker: `${ordered[1] ?? ''}.`,
          inline: parseInline(ordered[2] ?? ''),
        });
        index += 1;
      }
      blocks.push({
        type: 'ordered',
        items,
        key: `ordered-${blocks.length}`,
      });
      continue;
    }

    const quote = QUOTE_PATTERN.exec(line);
    if (quote !== null) {
      blocks.push({
        type: 'quote',
        inline: parseInline(quote[1] ?? ''),
        key: `quote-${blocks.length}`,
      });
      index += 1;
      continue;
    }

    if (isTableStart(lines, index)) {
      const headerCells = splitTableRow(line);
      const colCount = headerCells.length;
      const headers = headerCells.map((cell) => parseInline(cell));
      const rows: InlineSegment[][][] = [];
      index += 2; // 跳过表头与分隔行
      while (index < lines.length) {
        const rowLine = lines[index] ?? '';
        if (rowLine.trim().length === 0 || !rowLine.includes('|')) {
          break;
        }
        const cells = splitTableRow(rowLine);
        const normalized: InlineSegment[][] = [];
        for (let col = 0; col < colCount; col += 1) {
          normalized.push(parseInline(cells[col] ?? ''));
        }
        rows.push(normalized);
        index += 1;
      }
      blocks.push({
        type: 'table',
        headers,
        rows,
        key: `table-${blocks.length}`,
      });
      continue;
    }

    const paragraphLines: string[] = [line];
    index += 1;
    while (
      index < lines.length &&
      !isSpecialLine(lines[index] ?? '') &&
      !isTableStart(lines, index)
    ) {
      paragraphLines.push(lines[index] ?? '');
      index += 1;
    }
    blocks.push({
      type: 'paragraph',
      inline: parseInline(paragraphLines.join('\n')),
      key: `paragraph-${blocks.length}`,
    });
  }

  return blocks;
}

/**
 * 把模拟回复拆成适合渐进展示的块；代码块保持整块，避免闪烁。
 */
export function splitMockReplyIntoChunks(content: string, size = 12): string[] {
  const blocks = parseMarkdown(content);
  const chunks: string[] = [];

  for (const block of blocks) {
    if (block.type === 'code') {
      const fence = `\`\`\`${block.language ?? ''}\n${block.code}\n\`\`\`\n\n`;
      // Keep code fences intact so partial fences never render as paragraphs.
      chunks.push(fence);
      continue;
    }

    const text = blockToMarkdown(block);
    chunks.push(...splitText(text, size));
  }

  return chunks.length > 0 ? chunks : [''];
}

function splitText(text: string, size: number): string[] {
  const characters = Array.from(text);
  const chunks: string[] = [];
  for (let index = 0; index < characters.length; index += size) {
    chunks.push(characters.slice(index, index + size).join(''));
  }
  return chunks;
}

function blockToMarkdown(block: MarkdownBlock): string {
  switch (block.type) {
    case 'heading':
      return `${'#'.repeat(block.level)} ${inlineToMarkdown(block.inline)}\n\n`;
    case 'paragraph':
      return `${inlineToMarkdown(block.inline)}\n\n`;
    case 'bullets':
      return `${block.items
        .map((item) => `- ${inlineToMarkdown(item)}`)
        .join('\n')}\n\n`;
    case 'ordered':
      return `${block.items
        .map((item) => `${item.marker} ${inlineToMarkdown(item.inline)}`)
        .join('\n')}\n\n`;
    case 'quote':
      return `> ${inlineToMarkdown(block.inline)}\n\n`;
    case 'code':
      return `\`\`\`${block.language ?? ''}\n${block.code}\n\`\`\`\n\n`;
    case 'table': {
      const head = `| ${block.headers.map((h) => inlineToMarkdown(h)).join(' | ')} |`;
      const sep = `| ${block.headers.map(() => '---').join(' | ')} |`;
      const body = block.rows
        .map((row) => `| ${row.map((cell) => inlineToMarkdown(cell)).join(' | ')} |`)
        .join('\n');
      return `${[head, sep, body].filter((s) => s.length > 0).join('\n')}\n\n`;
    }
  }
}

function inlineToMarkdown(segments: readonly InlineSegment[]): string {
  return segments
    .map((segment) => {
      switch (segment.type) {
        case 'bold':
          return `**${segment.text}**`;
        case 'italic':
          return `*${segment.text}*`;
        case 'code':
          return `\`${segment.text}\``;
        case 'text':
          return segment.text;
      }
    })
    .join('');
}
