import React from 'react';
import { Link, useNavigate } from 'react-router-dom';
import { logout } from '../utils/api';

export default function NavBar() {
  const navigate = useNavigate();

  const handleLogout = async () => {
    await logout();
    navigate('/login');
  };

  return (
    <nav className="bg-gray-800 text-white p-4 flex justify-between items-center">
      <div className="flex space-x-4">
        <Link to="/" className="hover:underline">Home</Link>
        <Link to="/books" className="hover:underline">Books</Link>
        <Link to="/login" className="hover:underline">Login</Link>
      </div>
      <button onClick={handleLogout} className="bg-red-600 hover:bg-red-700 px-3 py-1 rounded">
        Logout
      </button>
    </nav>
  );
}
