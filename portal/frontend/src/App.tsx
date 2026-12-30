import { useEffect, useLayoutEffect, useState, type ReactNode } from "react";
import { BrowserRouter, Navigate, NavLink, Route, Routes, useLocation, useNavigate } from "react-router-dom";
import { SessionProvider, useSession } from "./session";
import { Spinner } from "./components/ui";
import AuthForm, { AuthLayout } from "./pages/Auth";
import Landing from "./pages/Landing";
import Forgot from "./pages/Forgot";
import Cabinet from "./pages/Cabinet";
import { TaskOpening } from "./pages/Countdown";
import ProfilePage from "./pages/Profile";
import Tasks from "./pages/Tasks";
import Task from "./pages/Task";
import Scoreboard from "./pages/Scoreboard";
import ChangePassword from "./pages/ChangePassword";
import Admin from "./pages/Admin";

import "./motion.css";

const symbols = {
  cabinet: "M3 10 12 3l9 7v11h-7v-7h-4v7H3Z",
  tasks: "M3 6a2 2 0 0 1 2-2h5l2 3h7a2 2 0 0 1 2 2v10a1 1 0 0 1-1 1H4a1 1 0 0 1-1-1ZM3 10h18",
  scoreboard: "M3 20V10h6v10M9 20V4h6v16M15 20v-7h6v7M2 20h20",
  profile: "M16 7a4 4 0 1 1-8 0 4 4 0 1 1 8 0ZM4 21a8 7 0 0 1 16 0Z",
};

function SectionIcon({ name }: { name: keyof typeof symbols }) {
  return <svg aria-hidden="true" viewBox="0 0 24 24" width="21" height="21" fill="none"
    stroke="currentColor" strokeWidth="1.7" strokeLinejoin="round" strokeLinecap="round">
    <path d={symbols[name]} />
  </svg>;
}

function Header() {
  const [menu, setMenu] = useState(false);
  const { me, loading, logout } = useSession();
  const { pathname } = useLocation();
  useEffect(() => { setMenu(false); }, [pathname, me]);
  useEffect(() => {
    if (!menu) return;
    function dismiss(event: Event) {
      if (!(event.target instanceof Element && event.target.closest(".guest-links"))) setMenu(false);
    }
    const desktop = matchMedia("(min-width: 841px)");
    const close = () => setMenu(false);
    desktop.addEventListener("change", close);
    document.addEventListener("pointerdown", dismiss);
    document.addEventListener("focusin", dismiss);
    return () => {
      desktop.removeEventListener("change", close);
      document.removeEventListener("pointerdown", dismiss);
      document.removeEventListener("focusin", dismiss);
    };
  }, [menu]);
  const navigate = useNavigate();
  const isStaff = me && me.role !== "participant";
  const ready = me?.profile_status === "ready";
  return (
    <header className="header">
      <div className="header-inner">
        <NavLink to="/" reloadDocument className="brand">
          Cyber<b>Quest</b> 2027
        </NavLink>
        {me && !me.must_change_password && (
          <nav className={isStaff ? "nav" : "nav participant-nav"} aria-label="Разделы платформы">
            {!isStaff && <NavLink to="/cabinet"><SectionIcon name="cabinet" />Кабинет</NavLink>}
            {!isStaff && (me.task_access_ready || !me.competition.tasks_visible || me.competition.phase === "before") && <NavLink to="/tasks"><SectionIcon name="tasks" />Задания</NavLink>}
            {!isStaff && ready && <NavLink to="/scoreboard"><SectionIcon name="scoreboard" />Рейтинг</NavLink>}
            {!isStaff && !ready && <>
              {me.competition.tasks_visible && me.competition.phase !== "before" && <span className="mobile-unavailable" aria-disabled="true"><SectionIcon name="tasks" />Задания</span>}
              <span className="mobile-unavailable" aria-disabled="true"><SectionIcon name="scoreboard" />Рейтинг</span>
            </>}
            {!isStaff && <NavLink to="/profile"><SectionIcon name="profile" />Профиль</NavLink>}
            {isStaff && <NavLink to="/admin">Организатору</NavLink>}
          </nav>
        )}
        <div className="header-user">
          {loading ? null : me ? (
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
            <div className="guest-links" onKeyDown={event => {
              if (event.key === "Escape") {
                setMenu(false);
                event.currentTarget.querySelector("button")?.focus();
              }
            }}>
              <button className="guest-toggle" aria-controls="guest-nav" aria-expanded={menu}
                onClick={() => setMenu(!menu)}>Меню</button>
              <nav className="public-nav" id="guest-nav" aria-label="Об олимпиаде" data-open={menu}
                onClick={() => setMenu(false)}>
                <a href="/#about">Об олимпиаде</a>
                <a href="/#tasks">Категории задач</a>
                <NavLink className="button" to="/register">Регистрация</NavLink>
              </nav>
            </div>
          )}
        </div>
      </div>
    </header>
  );
}

/** Пускает только вошедших; с временным паролем — сразу на смену пароля. */
function Private({ children, staff, tasks }: { children: ReactNode; staff?: boolean; tasks?: boolean }) {
  const { me, loading } = useSession();
  if (loading) return <Spinner />;
  if (!me) return <Navigate to="/login" replace />;
  if (me.must_change_password) return <Navigate to="/password" replace />;
  if (staff && me.role === "participant") return <Navigate to="/cabinet" replace />;
  if (tasks && (!me.competition.tasks_visible || me.competition.phase === "before")) {
    return <TaskOpening event={me.competition} />;
  }
  if (tasks && !me.task_access_ready) return <Navigate to="/cabinet#team" replace />;
  return <>{children}</>;
}

function Home() {
  const { me, loading } = useSession();
  if (loading) return <Spinner />;
  if (!me) return <Landing />;
  return <Navigate to={me.role === "participant" ? "/cabinet" : "/admin"} replace />;
}

function Portal() {
  const { pathname } = useLocation();
  const page = ["/login", "/register"].includes(pathname) ? "access" : pathname;
  const section = pathname.split("/")[1];
  useLayoutEffect(() => {
    window.scrollTo({ top: 0, behavior: "instant" });
  }, [page]);
  return (
    <>
        <Header />
        <main className="main" data-section={section} key={page}>
          <Routes>
            <Route path="/" element={<Home />} />
            <Route element={<AuthLayout />}>
              <Route path="/login" element={<AuthForm key="login" mode="login" />} />
              <Route path="/register" element={<AuthForm key="register" mode="register" />} />
            </Route>
            <Route path="/forgot" element={<Forgot />} />
            <Route path="/password" element={<ChangePassword />} />
            <Route path="/cabinet" element={<Private><Cabinet /></Private>} />
            <Route path="/profile" element={<Private><ProfilePage /></Private>} />
            <Route path="/tasks" element={<Private tasks><Tasks /></Private>} />
            <Route path="/tasks/:id" element={<Private tasks><Task /></Private>} />
            <Route path="/scoreboard" element={<Private><Scoreboard /></Private>} />
            <Route path="/admin" element={<Private staff><Admin /></Private>} />
            <Route path="*" element={<p>Страница не найдена. <NavLink to="/">На главную</NavLink></p>} />
          </Routes>
        </main>
    </>
  );
}

export default function App() {
  return <BrowserRouter><SessionProvider><Portal /></SessionProvider></BrowserRouter>;
}
