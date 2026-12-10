// Written by scripts/gen-settings-places.ts from Settings' own index and the English catalog; edit those, then run it.

/** A real place in Settings, as the person reads it in English. `advanced`: only Advanced mode shows it; `simplePath`:
 * where Simple mode shows it instead. `only`: the one kind of place or app it shows on. `note`: what it is and the state
 * it depends on, said with the path. */
export interface SettingsPlace {
  id: string;
  path: string;
  words: string[];
  advanced?: true;
  simplePath?: string;
  only?: string;
  note?: string;
}

export const SETTINGS_HOW_TO_OPEN = "Settings opens from the menu under the person's name at the bottom of the sidebar (or Cmd+, on a Mac, Ctrl+, elsewhere). Its first entry is named after the place (This computer, or the server's name).";

export const SETTINGS_PLACES = [
  {"id":"page:overview","path":"Settings → (the place's own name, at the top)","words":["overview","place","status","version","domain","address","sidebar"]},
  {"id":"page:devices","path":"Settings → Devices","words":["devices","device","my devices","all devices","device map","map","computers","laptops","servers","mac mini","vps","private network","jdxb","节点小宝","iepose","add a device","add device","phone","phones","phone & devices","pair","pairing","qr","code","iphone","android","mobile","tablet","wifi","wi-fi","anywhere","relay","remote","companion","connect your phone","get the phone app","pair a device","this server","remote access"]},
  {"id":"page:ai","path":"Settings → Models","words":["ai","大模型","llm","subscription","api","models","model providers","providers","api keys","keys","key","claude","anthropic","kimi","codex","qwen","gemini","google gemini","deepseek"]},
  {"id":"page:mcp","path":"Settings → Your MCP servers","words":["mcp","mcp servers","tools","servers","oauth","model context protocol"]},
  {"id":"page:bots","path":"Settings → You and your bots","words":["all bots","bots","about you","about me","profile","new bots","defaults","effort","limits","rules"],"advanced":true},
  {"id":"page:desktops","path":"Settings → Desktops & browser","words":["bot desktops","computer","desktop","desktops","browser","built-in browser","external browser","外部浏览器","控制模式","chrome","edge","cdp","proxy","socks5","private desktop","sandbox","docker","podman","container","vps","own server"],"advanced":true},
  {"id":"page:vault","path":"Settings → Vault","words":["vault","password","passwords","login","logins","secrets","2fa"]},
  {"id":"page:usage","path":"Settings → Spending","words":["spending","usage","cost","costs","tokens","money","runs","export csv"]},
  {"id":"page:transfer","path":"Settings → Import & export","words":["import","export","backup","backups","restore","bring"]},
  {"id":"page:data","path":"Settings → Data","words":["data","storage","attachments","cleanup","retention"],"advanced":true},
  {"id":"page:features","path":"Settings → Features","words":["features","turn off","turn on","hide","skill burger","skill burgers","tabs","thread tabs","awake","keep awake","sleep","唤醒","保持唤醒"]},
  {"id":"page:app","path":"Settings → This app","words":["this app","version","help","about","servers","your computers","environments","diagnostics","logs","tour"]},
  {"id":"page:general","path":"Settings → General","words":["general","language","typing","send","enter","notifications","sounds","startup","login"],"advanced":true},
  {"id":"page:appearance","path":"Settings → Appearance","words":["appearance","theme","skin","looks","dark mode","light mode","font","chat width","layout","threads","pins"]},
  {"id":"add-device","path":"Settings → Devices → Add a device","words":["add a device","add device","new device","add a computer","add a server","add a phone","connect a device"]},
  {"id":"private-network","path":"Settings → Devices → Private network (节点小宝)","words":["jdxb","节点小宝","iepose","private network","vpn","异地组网","内网穿透"],"only":"the desktop app, on this computer's own page"},
  {"id":"pair","path":"Settings → Devices → Phones and tablets → Add a phone","words":["phone","pair","pairing","qr","iphone","android","this server","pair a device","connect your phone","code","mobile","tablet","companion","get the phone app"]},
  {"id":"paired","path":"Settings → Devices → Phones and tablets","words":["paired","phones","remove","revoke","pair again"]},
  {"id":"wifi","path":"Settings → Devices → How your phone reaches this computer → Same Wi-Fi","words":["wifi","wi-fi","lan","local network"],"only":"the desktop app, on this computer's own page"},
  {"id":"relay","path":"Settings → Devices → How your phone reaches this computer → Anywhere, through Lantera","words":["anywhere","relay","away"],"only":"the desktop app, on this computer's own page"},
  {"id":"keep-awake","path":"Settings → Devices → How your phone reaches this computer → Keep this computer awake","words":["sleep","awake","overnight","scheduled"],"only":"the desktop app, on this computer's own page"},
  {"id":"always-on","path":"Settings → Devices → Always-on home → Use this computer as an always-on home","words":["always on","always-on","home server","spare computer","mac mini","mini","server at home","run all day","24/7","open at login","awake"],"only":"the desktop app, on this computer's own page"},
  {"id":"add-always-on","path":"Settings → Devices → Always-on home → Add a Mac mini or other always-on computer","words":["add a mac mini","add mac mini","add a computer","add always-on computer","mac mini","mini","home server","spare computer","move my bots"],"only":"the desktop app, on this computer's own page"},
  {"id":"other-computers","path":"Settings → Devices → Private network (节点小宝) → Your other computers","words":["jdxb","节点小宝","other computers","another computer","other computer","my other computer","computer","computers","laptop","desktop","mac","pc","share","connect to another computer","connect to a server"],"only":"the desktop app, on this computer's own page"},
  {"id":"https-address","path":"Settings → Devices → How your phone reaches this computer → HTTPS address","words":["https","web address","https address"],"advanced":true,"only":"the desktop app, on this computer's own page"},
  {"id":"domain","path":"Settings → (the place's own name, at the top) → Address","words":["domain","dns","https","custom domain"],"advanced":true,"only":"a server's own page"},
  {"id":"sidebar-color","path":"Settings → (the place's own name, at the top) → In the sidebar → Sidebar color","words":["color","colour","tint"]},
  {"id":"tianshu-backdrop","path":"Settings → (the place's own name, at the top) → In the sidebar → Tianshu background animation","words":["tianshu background","background animation","backdrop","wallpaper","天枢背景","背景动画"]},
  {"id":"other-assistant-backdrop","path":"Settings → (the place's own name, at the top) → In the sidebar → Other assistants background animation","words":["assistant background","other assistants background","background animation","backdrop","wallpaper","助手背景","背景动画"]},
  {"id":"sidebar-picture","path":"Settings → (the place's own name, at the top) → In the sidebar → Sidebar picture","words":["wallpaper","background","sidebar image","picture","banner","image"]},
  {"id":"show-helper","path":"Settings → (the place's own name, at the top) → In the sidebar → Show the helper in the sidebar","words":["helper","starter","default bot"]},
  {"id":"providers","path":"Settings → Models → Subscription","words":["subscription","model providers","models","engines","claude","anthropic","kimi","codex","qwen","gemini","google gemini","sign in","hidden providers","unhide"]},
  {"id":"api-providers","path":"Settings → Models → API","words":["api","deepseek","qwen api","api keys","api key","qwen","custom api","openai-compatible","base url","thinking","keys","key"]},
  {"id":"keys","path":"Settings → Models → Helpers and pictures","words":["keys","key","images","jev","aliyun","dashscope","百炼","阿里云","万相","小助手","图片","判断","other services"]},
  {"id":"backup-model","path":"Settings → Models → Backup model → Automatic recovery","words":["backup model","fallback","recovery"],"advanced":true},
  {"id":"routing","path":"Settings → Models → Routing and extraction","words":["decision and extraction","decision","extraction","routing","who answers","jev","typesafe","custom"],"advanced":true},
  {"id":"images","path":"Settings → Models → Images","words":["image generation","images","generate","picture"],"advanced":true},
  {"id":"mcp-servers","path":"Settings → Your MCP servers","words":["mcp","mcp servers","tools","servers","oauth"]},
  {"id":"about-you","path":"Settings → You and your bots → About you","words":["name","my name","photo","avatar","picture","profile","profile picture","about me","rules","rules for every bot"],"advanced":true},
  {"id":"new-bots","path":"Settings → You and your bots → New bots","words":["defaults","effort","reasoning","preset","share as preset"],"advanced":true},
  {"id":"limits","path":"Settings → You and your bots → Limits","words":["group turns","timeout","tool time limit","parallel threads","concurrency","keep warm"],"advanced":true},
  {"id":"parallel","path":"Settings → You and your bots → Limits → Parallel threads","words":["parallel","threads","concurrency"],"advanced":true},
  {"id":"group-turns","path":"Settings → You and your bots → Limits → Group turns","words":["group","turns"],"advanced":true},
  {"id":"skills","path":"Settings → You and your bots → Skills","words":["skills","library"],"advanced":true,"only":"a place with the skills library on"},
  {"id":"early","path":"Settings → You and your bots → Early features","words":["experimental","early","preview","write their own skills"],"advanced":true},
  {"id":"all-bots","path":"Settings → You and your bots","words":["all bots"],"advanced":true},
  {"id":"browser","path":"Settings → Desktops & browser → Built-in browser","words":["browser","profiles","browser profiles","open sites","new browser","external browser","control mode","外部浏览器","内置浏览器","控制模式","chrome","cdp"],"advanced":true},
  {"id":"desktop-kinds","path":"Settings → Desktops & browser → Desktops","words":["cloud desktop","sandbox","vps","own server","desktop"],"advanced":true},
  {"id":"saved-steps","path":"Settings → Desktops & browser → Repeat computer tasks without AI","words":["repeat","saved steps","without ai"],"advanced":true},
  {"id":"vault","path":"Settings → Vault","words":["password","passwords","login","logins","secrets","2fa","totp"]},
  {"id":"vault-computers","path":"Settings → Vault → Computers and browser","words":["e2b","sandbox","agent sandbox","aliyun","ppio","派欧","阿里云","智能体沙箱","极速版","云端桌面","cloud desktop","vps","ssh","own server"]},
  {"id":"spending","path":"Settings → Spending","words":["spending","cost","costs","tokens","money","usage"]},
  {"id":"ai-apps","path":"Settings → Import & export → Bring things in → From your AI apps","words":["import","bring","skills","mcp","claude code","codex","cursor","gemini","hermes","openclaw"]},
  {"id":"backup-import","path":"Settings → Import & export → Bring things in → Import backup","words":["restore","import","bring","backup","backups","bring back"]},
  {"id":"bring-in","path":"Settings → Import & export → Bring things in","words":["import","move from","bring"]},
  {"id":"backup-export","path":"Settings → Import & export → Take things out → Export full backup","words":["backup","backups","export","full backup","download"]},
  {"id":"take-out","path":"Settings → Import & export → Take things out","words":["export","backup"]},
  {"id":"clear-data","path":"Settings → Import & export → Clear data → Clear all data","words":["clear","clear data","reset","erase","wipe","start over","清空","清空数据","数据清空","清除数据","重置","抹掉"]},
  {"id":"storage","path":"Settings → Data → Storage","words":["attachments","clear attachments","event log","cleanup","retention"],"advanced":true},
  {"id":"your-computers","path":"Settings → This app → Your computers","words":["servers","connect to another computer","connect to a server","environments","switch"],"only":"the desktop app"},
  {"id":"help","path":"Settings → This app → Help","words":["help center","diagnostics","logs","tour","welcome tour"]},
  {"id":"language","path":"Settings → General → Language","words":["language","translate"],"advanced":true,"simplePath":"Settings → This app → Language"},
  {"id":"send-key","path":"Settings → General → Send messages with","words":["enter","return","shift+enter","new line","keyboard"],"advanced":true},
  {"id":"notifications","path":"Settings → General → Notifications","words":["notifications","notify","alerts","sounds","mute","silent","chime","feed"],"advanced":true,"simplePath":"Settings → This app → Notifications"},
  {"id":"startup","path":"Settings → General → Startup","words":["open at login","startup","launch"],"advanced":true,"only":"the desktop app"},
  {"id":"light-dark","path":"Settings → Appearance → Light or dark","words":["dark mode","night mode","light mode","dark","light","system"]},
  {"id":"theme","path":"Settings → Appearance → Theme","words":["skin","looks","themes"]},
  {"id":"bubbles","path":"Settings → Appearance → Use the bot's color for my messages","words":["message color","my messages","bubbles"]},
  {"id":"tool-calls","path":"Settings → Appearance → Chat","words":["tool calls","this run","chat width","font","typeface"]},
  {"id":"layout","path":"Settings → Appearance → Layout","words":["show your computers","rail","window frame","title bar","threads","tools layout","pinned","circles","universal pins","pinned panels"],"advanced":true},
  {"id":"skill-burger-switch","path":"Settings → Features → Skill Burger","words":["skill burger","skill burgers","burger","saved runs","workflows"]},
  {"id":"thread-tabs","path":"Settings → Features → Thread tabs","words":["tabs","threads"]},
  {"id":"suggested-replies","path":"Settings → Features → Suggested replies","words":["suggestions","autocomplete","next reply","tab"]},
  {"id":"wake-automations","path":"Settings → Features → Keep this computer awake","words":["sleep","overnight","scheduled","awake","keep awake","唤醒","保持唤醒"],"only":"the desktop app, on this computer's own page"},
  {"id":"bot-settings","path":"a bot's own Settings (click the bot's name at the top of its chat)","words":["a bot's own settings","approvals","safety","routines","memory","bot's notifications"]},
  {"id":"shortcuts","path":"the keyboard shortcut list (the menu under the person's name → Keyboard shortcuts)","words":["keyboard shortcuts","hotkeys","cheat sheet"]},
  {"id":"advanced-mode","path":"Settings → Advanced mode (the switch at the bottom of the list of pages)","words":["advanced","simple","advanced mode","simple mode","more settings"]},
  {"id":"sidebar","path":"the sidebar","words":["sidebar","order","pin","group","archive"]},
] as const satisfies readonly SettingsPlace[];

export type SettingsPlaceId = (typeof SETTINGS_PLACES)[number]["id"];
