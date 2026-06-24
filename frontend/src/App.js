import React from "react";
import "@/App.css";
import { BrowserRouter, Routes, Route } from "react-router-dom";
import { Toaster } from "@/components/ui/sonner";
import { AuthProvider } from "@/contexts/AuthContext";
import { ThemeProvider } from "@/contexts/ThemeContext";
import { ProtectedRoute } from "@/components/ProtectedRoute";

import Login from "@/pages/Login";
import Register from "@/pages/Register";
import Home from "@/pages/Home";
import AddWord from "@/pages/AddWord";
import Test from "@/pages/Test";
import Results from "@/pages/Results";
import Statistics from "@/pages/Statistics";
import SessionStats from "@/pages/SessionStats";

export default function App() {
  return (
    <ThemeProvider>
      <AuthProvider>
        <BrowserRouter>
          <Routes>
            <Route path="/login" element={<Login />} />
            <Route path="/register" element={<Register />} />
            <Route path="/" element={<ProtectedRoute><Home /></ProtectedRoute>} />
            <Route path="/session/:sessionId/add-word" element={<ProtectedRoute><AddWord /></ProtectedRoute>} />
            <Route path="/session/:sessionId/test" element={<ProtectedRoute><Test /></ProtectedRoute>} />
            <Route path="/test/:testId/results" element={<ProtectedRoute><Results /></ProtectedRoute>} />
            <Route path="/statistics" element={<ProtectedRoute><Statistics /></ProtectedRoute>} />
            <Route path="/session/:sessionId/stats" element={<ProtectedRoute><SessionStats /></ProtectedRoute>} />
          </Routes>
          <Toaster richColors closeButton position="top-right" />
        </BrowserRouter>
      </AuthProvider>
    </ThemeProvider>
  );
}
