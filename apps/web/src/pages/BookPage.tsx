import React, { useEffect, useState } from 'react';
import { useParams } from 'react-router-dom';
import { apiRequest } from '../utils/api';

interface Book {
  id: string;
  title: string;
  subtitle?: string | null;
  description?: string | null;
  isbn?: string | null;
}

export default function BookPage() {
  const { id } = useParams<{ id: string }>();
  const [book, setBook] = useState<Book | null>(null);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    const fetchBook = async () => {
      if (!id) return;
      try {
        const res = await apiRequest(`/books/${id}`);
        if (!res.ok) {
          const err = await res.json();
          setError(err.title || 'Failed to fetch book');
          return;
        }
        const data = await res.json();
        setBook(data);
      } catch (e) {
        setError('Network error');
      }
    };
    fetchBook();
  }, [id]);

  if (error) return <div className="p-4 text-red-600">{error}</div>;
  if (!book) return <div className="p-4">Loading...</div>;

  return (
    <div className="p-8">
      <h1 className="text-3xl font-bold mb-4">{book.title}</h1>
      {book.subtitle && <h2 className="text-xl mb-2">{book.subtitle}</h2>}
      {book.description && <p className="mb-4">{book.description}</p>}
      {book.isbn && <p>ISBN: {book.isbn}</p>}
    </div>
  );
}
