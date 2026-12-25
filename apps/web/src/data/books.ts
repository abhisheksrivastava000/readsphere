export type Book = {
  id: string;
  title: string;
  author: string;
  genre: string;
  description: string;
  tagline: string;
  rating: number;
  ratingCount: number;
  readTime: string;
  wordCount: number;
  price: number;
  priceInr?: number;
  currency?: string;
  audiobookPrice?: number | null;
  audiobookPriceInr?: number | null;
  formats?: string[];
  uploaded?: boolean;
  cover: string;
  accent: string;
  featured?: boolean;
};

export const books: Book[] = [
  {
    id: 'small-hours',
    title: 'The Small Hours',
    author: 'Mara Ellery',
    genre: 'Literary fiction',
    description:
      'On a quiet island where the lighthouse has gone dark, a mapmaker returns home to piece together the story her family left unfinished. The Small Hours is a tender novel about memory, belonging, and the places that keep calling us back.',
    tagline: 'Some places remember us better than we remember ourselves.',
    rating: 4.9,
    ratingCount: 284,
    readTime: '5 hr read',
    wordCount: 68000,
    price: 12.99,
    cover: 'cover-rose',
    accent: 'island',
    featured: true,
  },
  {
    id: 'field-notes',
    title: 'Field Notes for Tomorrow',
    author: 'Jonah Park',
    genre: 'Personal growth',
    description:
      'A thoughtful, practical guide to making room for the life you mean to live. Through small experiments and generous questions, Jonah Park helps us trade perfect plans for meaningful progress.',
    tagline: 'A practical guide to a more intentional life.',
    rating: 4.8,
    ratingCount: 196,
    readTime: '3 hr read',
    wordCount: 42000,
    price: 9.99,
    cover: 'cover-sage',
    accent: 'sun',
  },
  {
    id: 'blue-hour',
    title: 'A Map of the Blue Hour',
    author: 'Rhea Solis',
    genre: 'Mystery',
    description:
      'A cartographer receives a set of impossible coordinates that point to a town erased from every map. Finding it is only the beginning of a mystery that has been waiting beneath the surface for generations.',
    tagline: 'Every map has an edge. This one has a secret.',
    rating: 4.7,
    ratingCount: 142,
    readTime: '6 hr read',
    wordCount: 83000,
    price: 14.99,
    cover: 'cover-blue',
    accent: 'moon',
  },
  {
    id: 'good-weather',
    title: 'The Art of Good Weather',
    author: 'Clara Finch',
    genre: 'Essays',
    description:
      'A collection of warm, observant essays about paying attention: to a changing garden, to old friendships, and to the everyday rituals that quietly make a life.',
    tagline: 'Small observations for brighter days.',
    rating: 4.9,
    ratingCount: 318,
    readTime: '2 hr read',
    wordCount: 28000,
    price: 8.99,
    cover: 'cover-yellow',
    accent: 'flower',
  },
  {
    id: 'quiet-orbit',
    title: 'A Quiet Orbit',
    author: 'Niko Wren',
    genre: 'Science fiction',
    description:
      'Far beyond the last relay station, a communications engineer begins receiving messages from a ship that should not exist. A luminous, intimate story about distance, connection, and what we carry into the dark.',
    tagline: 'The universe is vast. A voice can still find you.',
    rating: 4.6,
    ratingCount: 173,
    readTime: '4 hr read',
    wordCount: 61000,
    price: 11.99,
    cover: 'cover-violet',
    accent: 'orbit',
  },
  {
    id: 'slow-kitchen',
    title: 'The Slow Kitchen',
    author: 'Amara Dev',
    genre: 'Food & home',
    description:
      'An invitation to cook with the seasons, use what you have, and find a little joy in the ordinary. Includes flexible recipes and stories from a much-loved neighborhood kitchen.',
    tagline: 'Good food, no rush.',
    rating: 4.8,
    ratingCount: 91,
    readTime: '2 hr read',
    wordCount: 25000,
    price: 10.99,
    cover: 'cover-orange',
    accent: 'harvest',
  },
  {
    id: 'glass-garden',
    title: 'The Glass Garden',
    author: 'Elias North',
    genre: 'Fantasy',
    description:
      'In a city where every garden is made of glass, a young caretaker discovers that one impossible seed can grow through anything. A quietly magical adventure about care, courage, and starting again.',
    tagline: 'Even the smallest seed can change a city.',
    rating: 4.7,
    ratingCount: 207,
    readTime: '5 hr read',
    wordCount: 72000,
    price: 13.99,
    cover: 'cover-green',
    accent: 'leaves',
  },
  {
    id: 'between-lines',
    title: 'Between the Lines',
    author: 'Sana Iqbal',
    genre: 'Romance',
    description:
      'Two writers meet in the margins of a shared bookshop, leaving each other notes neither planned to answer. A bright, slow-burn story about finding your way to the right words.',
    tagline: 'A story written one note at a time.',
    rating: 4.8,
    ratingCount: 156,
    readTime: '4 hr read',
    wordCount: 54000,
    price: 10.99,
    cover: 'cover-pink',
    accent: 'heart',
  },
];

export const genres = [
  'Literary fiction',
  'Mystery',
  'Science fiction',
  'Personal growth',
  'Fantasy',
  'Essays',
  'Romance',
  'Food & home',
];

export const getBook = (id: string | undefined) =>
  books.find((book) => book.id === id);
