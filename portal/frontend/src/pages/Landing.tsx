import { useEffect } from "react";

export default function Landing() {
  useEffect(() => { window.location.replace("/" + window.location.search + window.location.hash); }, []);
  return <a href="/">Об олимпиаде</a>;
}
