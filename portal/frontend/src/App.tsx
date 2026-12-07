import type { ReactNode } from "react";
import { BrowserRouter, Navigate, NavLink, Route, Routes, useNavigate } from "react-router-dom";
import { SessionProvider, useSession } from "./session";
import { Spinner } from "./components/ui";
import Login from "./pages/Login";
import Register from "./pages/Register";
import Forgot from "./pages/Forgot";
import Cabinet from "./pages/Cabinet";
import ProfilePage from "./pages/Profile";
import Tasks from "./pages/Tasks";
import Task from "./pages/Task";
import Scoreboard from "./pages/Scoreboard";
import ChangePassword from "./pages/ChangePassword";
import Admin from "./pages/Admin";

function Header() {
  const { me, logout } = useSession();
  const navigate = useNavigate();
  const isStaff = me && me.role !== "participant";
  const ready = me?.profile_status === "ready";
  return (
    <header className="header">
      <div className="header-inner">
        <NavLink to="/" className="brand">CTF-олимпиада</NavLink>
        {me && !me.must_change_password && (
          <nav className="nav">
            {!isStaff && <NavLink to="/cabinet">Кабинет</NavLink>}
            {!isStaff && ready && <NavLink to="/tasks">Задания</NavLink>}
            {!isStaff && ready && <NavLink to="/scoreboard">Рейтинг</NavLink>}
            {!isStaff && <NavLink to="/profile">Профиль</NavLink>}
            {isStaff && <NavLink to="/admin">Организатору</NavLink>}
          </nav>
        )}
        <div className="header-user">
          {me ? (
            <>
              <span>{me.profile?.nickname || me.email}</span>
              <button
                className="btn secondary small"
                onClick={async () => {
                  await logout();
                  navigate("/login");
                }}
              >
                Выйти
              </button>
            </>
          ) : (
            <>
              <NavLink to="/login">Вход</NavLink>
              <NavLink to="/register" className="btn small">Регистрация</NavLink>
            </>
          )}
        </div>
      </div>
    </header>
  );
}

/** Пускает только вошедших; с временным паролем — сразу на смену пароля. */
function Private({ children, staff }: { children: ReactNode; staff?: boolean }) {
  const { me, loading } = useSession();
  if (loading) return <Spinner />;
  if (!me) return <Navigate to="/login" replace />;
  if (me.must_change_password) return <Navigate to="/password" replace />;
  if (staff && me.role === "participant") return <Navigate to="/cabinet" replace />;
  return <>{children}</>;
}

function Home() {
  const { me, loading } = useSession();
  if (loading) return <Spinner />;
  if (!me) return <Navigate to="/login" replace />;
  return <Navigate to={me.role === "participant" ? "/cabinet" : "/admin"} replace />;
}

export default function App() {
  return (
    <BrowserRouter>
      <SessionProvider>
        <Header />
        <main className="main">
          <Routes>
            <Route path="/" element={<Home />} />
            <Route path="/login" element={<Login />} />
            <Route path="/register" element={<Register />} />
            <Route path="/forgot" element={<Forgot />} />
            <Route path="/password" element={<ChangePassword />} />
            <Route path="/cabinet" element={<Private><Cabinet /></Private>} />
            <Route path="/profile" element={<Private><ProfilePage /></Private>} />
            <Route path="/tasks" element={<Private><Tasks /></Private>} />
            <Route path="/tasks/:id" element={<Private><Task /></Private>} />
            <Route path="/scoreboard" element={<Private><Scoreboard /></Private>} />
            <Route path="/admin" element={<Private staff><Admin /></Private>} />
            <Route path="*" element={<p>Страница не найдена. <NavLink to="/">На главную</NavLink></p>} />
          </Routes>
        </main>
      </SessionProvider>
    </BrowserRouter>
  );
}
