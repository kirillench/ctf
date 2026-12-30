import { useEffect, useState, type FormEvent } from "react";
import { api, ApiError } from "../api";
import { useSession } from "../session";
import "./teams.css";

type Member = { participant_id: number; nickname: string; captain: boolean; me: boolean };
type Team = { id: number; name: string; invite: string | null; captain: boolean; members: Member[] };
const key = "cq-team-invite";
const failure = (e: unknown) => e instanceof ApiError ? e.message : "Не удалось связаться с порталом";
const tokenOf = (s:string) => s.trim().match(/(?:^|#join=)([\w-]{32})$/)?.[1] ?? "";

export function TeamPanel({ ready, locked, onChange }: { ready: boolean; locked: boolean; onChange: () => void }) {
  const { refresh } = useSession();
  const [team,setTeam] = useState<Team | null>();
  const [token,setToken] = useState(() => sessionStorage.getItem(key) || "");
  const [preview,setPreview] = useState<{name:string;size:number}>();
  const [name,setName] = useState("");
  const [link,setLink] = useState("");
  const [busy,setBusy] = useState(false);
  const [error,setError] = useState("");
  const [notice,setNotice] = useState("");
  const [version,setVersion] = useState(0);
  const url = team?.invite ? location.origin + "/cabinet#join=" + team.invite : "";
  useEffect(() => {
    if (!ready) return;
    let active = true;
    setError("");
    setPreview(undefined);
    api<Team | null>("/api/team").then(async data => {
      if (!active) return;
      setTeam(data);
      if (token && !data && !locked) {
        const invite = await api<{name:string;size:number}>("/api/team/preview",{method:"POST",body:{token}});
        if (active) setPreview(invite);
      }
    }).catch(e => { if (active) setError(failure(e)); });
    return () => {active=false;};
  }, [ready,locked,token,version]);

  function clearInvite() {
    sessionStorage.removeItem(key);
    setToken(""); setLink(""); setPreview(undefined);
  }
  async function submit(action: "create" | "join" | "rotate" | "leave" | "kick", member?: Member) {
    if (busy || locked) return;
    if (action === "rotate" && !confirm("Старая ссылка перестанет работать. Заменить её?")) return;
    if (action === "leave" && team) {
      const effect = team.members.length === 1 ? "Пустая команда будет удалена."
        : team.captain ? "Капитаном станет тот, кто вступил раньше остальных. Ссылка изменится." : "";
      if (!confirm("Выйти из команды «" + team.name + "»? " + effect + " Ваш аккаунт сохранится.")) return;
    }
    if (action === "kick" && (!member || !confirm("Исключить «" + member.nickname + "» из команды? Старая ссылка перестанет работать. Аккаунт участника сохранится."))) return;
    const body = action === "create" ? {name} : action === "join" ? {token}
      : action === "leave" ? {team_id: team?.id}
      : action === "kick" ? {team_id: team?.id, participant_id: member?.participant_id} : {};
    setBusy(true);setError("");setNotice("");
    try {
      const result = await api<Team | null>("/api/team" + (action === "create" ? "" : "/" + action),
        {method:"POST",body});
      setTeam(result); setName(""); clearInvite(); await refresh(); onChange();
      setNotice({
        create: "Команда создана.", join: "Вы вступили в команду.", rotate: "Ссылка заменена.",
        leave: "Вы вышли из команды.", kick: "Участник исключён. Пригласительная ссылка обновлена.",
      }[action]);
    } catch (e) {setError(failure(e));}
    finally {setBusy(false);}
  }
  async function share() {
    try { await navigator.clipboard.writeText(url); setNotice("Ссылка скопирована."); }
    catch { setNotice("Выделите ссылку и скопируйте её вручную."); }
  }
  if (!ready && !token) return null;
  return <section className="crew" id="team">
    <div className="crew-heading"><h2>{team?.name || "Моя команда"}</h2>
      {ready && <button className="linkbtn" disabled={busy} onClick={() => {setVersion(v=>v+1);setNotice("");refresh().then(onChange).catch(e=>setError(failure(e)));}}>Обновить</button>}</div>
    {!ready ? <p>{locked ? "Приём в команды закрыт." : "Приглашение сохранено. Вы сможете принять его после заполнения и допуска профиля."}</p>
    : team ? <div className="crew-grid">
      <div><p>Состав · {team.members.length} из 5</p>
        <ol>{team.members.map(m => <li key={m.participant_id}>
          <div><b>{m.nickname}</b>{m.me && " · вы"}</div>
          {m.captain && <span>Капитан</span>}
          {!locked && team.captain && !m.me && !m.captain &&
            <button className="linkbtn" disabled={busy} aria-label={"Исключить " + m.nickname}
              onClick={() => submit("kick", m)}>Исключить</button>}
        </li>)}</ol>
        {!locked && <button className="btn secondary" disabled={busy} onClick={()=>submit("leave")}>Выйти из команды</button>}
      </div>
      <div>
        {token && <p>Вы уже в команде. <button className="linkbtn" onClick={clearInvite}>Закрыть приглашение</button></p>}
        {url && !locked && team.members.length < 5 ? <>
          <label>Пригласительная ссылка<input aria-label="Пригласительная ссылка" readOnly value={url} onFocus={e=>e.target.select()} /></label>
          <div className="crew-actions"><button className="btn" onClick={share}>Скопировать</button>
            <button disabled={busy} className="linkbtn" onClick={()=>submit("rotate")}>Заменить ссылку</button></div>
        </> : <p>{locked ? "Состав команды зафиксирован." : team.members.length === 5 ? "Команда в полном составе." : "Ссылку для новых участников выдаёт капитан."}</p>}
        {!locked && <p>Состав можно менять до назначенного старта. Если старт не задан, изменения доступны до финиша.</p>}
        <p>Каждое задание засчитывается один раз. Баллы получает автор первого верного ответа в команде.</p>
      </div>
    </div> : team === undefined ? !error && <p>Загружаем состав…</p> : locked ? <p>Приём в команды закрыт. Обратитесь к организатору.</p> : <>
      <p>Вступите или создайте команду до 5 участников. Сменить команду возможно до момента открытия заданий.</p>
      {token ? <div>
        {preview && <p>Вас приглашают в команду <b>«{preview.name}»</b> · {preview.size} из 5</p>}
        <div className="crew-actions">
          {preview && <button disabled={busy || preview.size >= 5} className="btn" onClick={()=>submit("join")}>
            {preview.size >= 5 ? "Нет свободных мест" : "Вступить в команду"}</button>}
          <button disabled={busy} className="linkbtn" onClick={clearInvite}>Отклонить приглашение</button>
        </div></div> : <div className="crew-grid">
        <form onSubmit={e=>{e.preventDefault();submit("create");}}>
          <label>Название команды<input required minLength={2} maxLength={40} value={name} onChange={e=>setName(e.target.value)} placeholder="От 2 до 40 символов" /></label>
          <button className="btn" disabled={busy}>Создать команду</button>
        </form>
        <form onSubmit={e=>{e.preventDefault(); const t=tokenOf(link); if(!t){setError("Проверьте ссылку от капитана");return;}setToken(t);}}>
          <label>Приглашение от капитана<input required value={link} onChange={e=>setLink(e.target.value)} placeholder="Вставьте ссылку" /></label>
          <button className="btn" disabled={busy}>Проверить приглашение</button>
        </form>
      </div>}
    </>}
    {error && <p role="alert">{error}</p>}{notice && <p role="status">{notice}</p>}
  </section>;
}

type Rules = {mixed:boolean;multiplier:number;first:number;second:number;third:number;locked:boolean;existing:string[]};
export function TeamRules() {
  const [rules,setRules] = useState<Rules>();
  const [error,setError] = useState("");
  const [saved,setSaved] = useState(false);
  const [busy,setBusy] = useState(false);
  useEffect(()=>{api<Rules>("/api/team/rules").then(setRules).catch(e=>setError(failure(e)));},[]);
  async function save(e:FormEvent) {
    e.preventDefault();
    if (!rules || busy) return;
    setBusy(true);setError("");setSaved(false);
    try {setRules(await api<Rules>("/api/team/rules",{method:"PUT",body:rules}));setSaved(true);}
    catch(e){setError(failure(e));}finally{setBusy(false);}
  }
  return <form className="event-editor crew-rules" onSubmit={save} onChange={()=>setSaved(false)}>
    {rules && <>
      <h2>Команды и баллы</h2>
      <label className="crew-toggle"><input type="checkbox" checked={rules.mixed} onChange={e=>setRules({...rules,mixed:e.target.checked})} />
        Разрешить смешанные команды школ и колледжей</label>
      <p>От 1 до 5 человек. Изменение действует на новые вступления. Существующие составы сохраняются.</p>
      {!!rules.existing.length && <p>Смешанные команды · {rules.existing.join(", ")}</p>}
      <div className="crew-fields">
        {([["multiplier","Множитель цены"],["first","First Blood, %"],["second","Second Blood, %"],["third","Third Blood, %"]] as const)
          .map(([k,label])=><label key={k}>{label}<input type="number" disabled={rules.locked} required min={k==="multiplier"?1:0}
            max={k==="multiplier"?50:100} value={Number.isNaN(rules[k]) ? "" : rules[k]} onChange={e=>setRules({...rules,[k]:e.target.valueAsNumber})}/></label>)}
      </div>
      <p>Стартовая цена равна стоимости в CTFd, умноженной на множитель. С десятой команды остаётся 50%. Бонусы считаются от стартовой цены.</p>
      <p>{rules.locked ? "Первое решение принято. Цена и бонусы зафиксированы." : "Цена и бонусы фиксируются после первого решения."}</p>
      <button className="btn" disabled={busy}>Сохранить</button>
    </>}
    {error && <p role="alert">{error}</p>}{saved && <p role="status">Настройки сохранены.</p>}
  </form>;
}
