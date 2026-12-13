// apps/web/src/pages/BooksPage.tsx
import React, { useEffect, useState } from "react";
import { Link } from "react-router-dom";
import { apiRequest } from "../utils/api";

type Book = {
  id: string;
  title: string;
  author?: string; // optional – backend may not provide
};

export const BooksPage: React.FC = () => {
  const [books, setBooks] = useState<Book[]>([]);
  const [loading, setLoading] = useState<boolean>(true);
  const [error, setError] = useState<string | null>(null);
  const [page, setPage] = useState<number>(1);
  const pageSize = 10;

  const fetchBooks = async (skip: number, take: number) => {
    setLoading(true);
    setError(null);
    try {
      const response = await apiRequest(`/books?skip=${skip}&take=${take}`);
      if (!response.ok) {
        const problem = await response.json();
        throw new Error(problem.detail ?? problem.title ?? 'Failed to load books');
      }
      const data: Book[] = await response.json();
      setBooks(data);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to load books');
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    const skip = (page - 1) * pageSize;
    fetchBooks(skip, pageSize);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [page]);

  if (loading) {
    return <div className="p-4">Loading books...</div>;
  }

  if (error) {
    return <div className="p-4 text-red-600">Error: {error}</div>;
  }

  const hasPrev = page > 1;
  const hasNext = books.length === pageSize; // simple heuristic – if full page returned, more may exist

  return (
    <div className="p-4">
      <h1 className="text-2xl font-bold mb-4">Books</h1>
      {books.length === 0 ? (
        <p>No books available.</p>
      ) : (
        <ul className="space-y-2">
          {books.map((book) => (
            <li key={book.id} className="border p-2 rounded hover:bg-gray-50">
              <Link to={`/book/${book.id}`} className="text-blue-600 hover:underline">
                {book.title}{book.author ? ` - ${book.author}` : ""}
              </Link>
            </li>
          ))}
        </ul>
      )}
      <div className="mt-4 flex justify-between items-center">
        <button
          onClick={() => setPage((p) => Math.max(p - 1, 1))}
          disabled={!hasPrev}
          className={`px-4 py-2 rounded ${hasPrev ? "bg-blue-500 hover:bg-blue-600" : "bg-gray-300 cursor-not-allowed"} text-white`}
        >
          Previous
        </button>
        <span>Page {page}</span>
        <button
          onClick={() => setPage((p) => p + 1)}
          disabled={!hasNext}
          className={`px-4 py-2 rounded ${hasNext ? "bg-blue-500 hover:bg-blue-600" : "bg-gray-300 cursor-not-allowed"} text-white`}
        >
          Next
        </button>
      </div>
    </div>
  );
};

export default BooksPage;
