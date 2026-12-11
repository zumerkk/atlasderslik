import type { AtlasCurriculumInput } from './atlas-ai.curriculum.service';

const opening = '(?:merhaba|selam|selamlar|günaydın|iyi günler|iyi akşamlar|iyi geceler)(?: atlas(?: ?a[iı])?)?';
const invitation = '(?:sana|size) (?:bir şey|birşey|bir sey) (?:anlatacağım|anlatıcam|anlatmak istiyorum|söyleyeceğim|söylemek istiyorum|anlatabilir miyim)';
const greeting = new RegExp(`^(?:${opening}(?: nasılsın(?:ız)?)?(?: ${invitation})?|nasılsın(?:ız)?(?: ${invitation})?|${invitation})$`, 'u');

/** A closed, text-only greeting cannot delegate arbitrary content to a model. */
export function atlasFixedGreeting(input: AtlasCurriculumInput): string | undefined {
  if (typeof input.message !== 'string' || input.message.length > 200 || input.mode === 'image'
    || input.image || input.images?.length || input.history?.some(message => message.image)) return undefined;
  const text = input.message.normalize('NFKC').toLocaleLowerCase('tr-TR').replace(/[.!?,;:]+/g, ' ').replace(/\s+/gu, ' ').trim();
  if (!greeting.test(text)) return undefined;
  // Deliberately ignore all history and account records: no educational answer,
  // personal facts, provider call or instruction from the request is used here.
  return 'Merhaba! Buradayım, seni dinliyorum. Anlatmak istediğini yazabilirsin.';
}
