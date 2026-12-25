import type { AtlasCurriculumTopic } from './atlas-ai.curriculum.service';

/** A display excerpt, never an alternate curriculum scope or model prompt. */
export function atlasStudyExcerpt(text: string): string {
  const readable = text.replace(/\s+/gu, ' ').trim();
  if (readable.length <= 900) return readable;
  const start = readable.slice(0, 900);
  const sentenceEnds = [...start.matchAll(/[.!?](?=\s|$)/gu)];
  const lastSentence = sentenceEnds.at(-1)?.index;
  const boundary = lastSentence !== undefined && lastSentence >= 200 ? lastSentence + 1 : start.lastIndexOf(' ');
  return `${start.slice(0, boundary > 0 ? boundary : start.length)}…`;
}

// Entities preserve literal source punctuation without introducing Markdown,
// HTML or the chat renderer's backslash-delimited math syntax.
const displayText = (text: string) => text.replace(/\s+/gu, ' ').trim().replace(/[&\\`*_{}\[\]()<>#|~$]/gu,
  character => `&#${character.codePointAt(0)};`);

/** Fixed study instructions quote reviewed source data; no solution or new lesson is generated. */
export function atlasStudyCard(topic: AtlasCurriculumTopic, schoolYear: string): string {
  const focus = topic.outcomes[0];
  const codes = topic.outcomes.map(outcome => displayText(outcome.code)).join(', ');
  return [
    `**Konu kartın: ${displayText(topic.name)}**`,
    `${topic.gradeLevel}. sınıf · ${displayText(topic.subject)} · ${displayText(schoolYear)}`,
    'Bu kart, onaylı resmî metni okuyup kendi çalışma notunu hazırlaman için düzenlendi.',
    `**Onaylı öğrenme çıktıları:** ${codes}`,
    `**Bugünkü odak: ${displayText(focus.code)}**`,
    `Resmî metinden alıntı:\n> ${displayText(atlasStudyExcerpt(focus.text))}`,
    'Alıntıyı, kaynak belgedeki süreçler ve kapsam açıklamalarıyla birlikte oku.',
    '**10 dakikalık çalışma**',
    `1. Yukarıdaki ${displayText(focus.code)} metnini iki kez oku. Metinde geçen iki anahtar ifadeyi defterine aynen yaz. (3 dk)`,
    '2. Bu öğrenme çıktısının senden ne yapmanı istediğini kendi cümlenle yaz. Cümleni alıntıdaki bir ifadeyle ilişkilendir. (4 dk)',
    '3. Kaynak metinle notunu karşılaştır; eksik veya anlamadığın yeri işaretle ve öğretmenine soracağın bir soru hazırla. (3 dk)',
    `**Kaynak:** ${displayText(topic.sourceTitle)}`,
    `**Bölüm:** ${displayText(topic.sourceLocator)} · **Sürüm:** ${displayText(topic.version)}`,
    `[Resmî belgenin tamamını aç](<${new URL(topic.sourceUrl).href}>)`,
  ].join('\n\n');
}
