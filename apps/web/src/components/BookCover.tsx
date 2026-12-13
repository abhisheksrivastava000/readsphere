import type { Book } from '../data/books';

type Props = {
  book: Pick<Book, 'title' | 'author' | 'genre' | 'cover' | 'accent'>;
  size?: 'small' | 'large';
};

export default function BookCover({ book, size = 'small' }: Props) {
  return (
    <div
      className={`book-cover ${book.cover} book-cover-${size}`}
      aria-label={`${book.title} by ${book.author}`}
      role="img"
    >
      <span className="cover-genre">{book.genre}</span>
      <span className={`cover-art art-${book.accent}`} aria-hidden="true" />
      <span className="cover-title">{book.title}</span>
      <span className="cover-author">{book.author}</span>
    </div>
  );
}
