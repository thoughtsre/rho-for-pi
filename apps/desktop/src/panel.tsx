import { Panel } from "./panel/panel.tsx";
import { start } from "./start.tsx";

document.documentElement.classList.add("is-panel");
await start(() => <Panel />);
