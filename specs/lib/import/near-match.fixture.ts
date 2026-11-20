// Real FM name pairs for the possible-match hint (ADR 0014 §5): how a file
// and a squad spell one player differently, and pairs of different players
// close enough to tempt a looser rule. Each pair is the file's name, then the
// squad's.

/** One player, two spellings: the hint must show. */
export const SHOULD_HINT: readonly (readonly [string, string])[] = [
  // Rule 1, edit distance.
  ['Jon Smith', 'John Smith'],
  ['Odegard', 'Ødegaard'],
  ['Martin Odegard', 'Martin Ødegaard'],
  ['Mykhailo Mudryk', 'Mykhaylo Mudryk'],
  ['Silva', 'Silvan'],
  ['Kepa', 'Kepka'],
  // Rule 2, token containment, whole or as a prefix or abbreviation.
  ['Vinícius Jr.', 'Vinícius Júnior'],
  ['Son', 'Son Heung-min'],
  ['Heung-min Son', 'Son Heung-min'],
  ['Alexander-Arnold', 'Trent Alexander-Arnold'],
  ['Bruno Fernandes', 'Bruno Miguel Borges Fernandes'],
  ['Rodrigo De Paul', 'Rodrigo Javier De Paul'],
  ['Alex Oxlade', 'Alex Oxlade-Chamberlain'],
  // Rule 3, initial plus surname.
  ['J. Smith', 'John Smith'],
  ['K. De Bruyne', 'Kevin De Bruyne'],
  ['Mohamed Salah', 'M. Salah'],
]

/** Different players: the hint must not show. */
export const MUST_NOT_HINT: readonly (readonly [string, string])[] = [
  ['Ben White', 'Ben Davies'],
  ['Gabriel Jesus', 'Gabriel Martinelli'],
  ['Kai Havertz', 'Kieran Tierney'],
  ['Martin Ødegaard', 'Martin Zubimendi'],
  ['Ronaldo', 'Ronaldinho'],
  ['Jorginho', 'Jorge'],
  ['Kim Min-jae', 'Kim Jin-su'],
  ['Declan Rice', 'Declan Frith'],
  ['Neto', 'Nuno'],
  ['David Raya', 'David Rice'],
  ['J. Smith', 'Jack Smithson'],
  ['T. Partey', 'Jack Partey'],
  // A short first name inside a longer one is not an abbreviation.
  ['Ben Silva', 'Bernardo Silva'],
  ['Kai Havertz', 'Kalvin Havertz'],
]
