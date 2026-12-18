import { useEffect, useMemo, useRef, useState, type ChangeEvent, type CSSProperties, type FormEvent, type MouseEvent as ReactMouseEvent } from "react";
import {
  Activity,
  ArrowRight,
  ArrowUpRight,
  Bell,
  Camera,
  Check,
  CheckCircle2,
  ChevronDown,
  ChevronRight,
  CircleHelp,
  Clock3,
  Copy,
  FileClock,
  Gauge,
  History,
  LayoutDashboard,
  Smartphone,
  Tablet,
  Laptop,
  Gamepad2,
  Box,
  LifeBuoy,
  LoaderCircle,
  LockKeyhole,
  KeyRound,
  Users,
  LogOut,
  Menu,
  Monitor,
  MoreHorizontal,
  Palette,
  Plus,
  RadioTower,
  RefreshCw,
  Search,
  Settings2,
  ShieldCheck,
  Sparkles,
  Trash2,
  Tv,
  UserRound,
  X,
  Zap,
} from "lucide-react";
import { API_BASE_URL } from "./config";
import { parseAssistedText } from "./assisted-clipboard.js";

type ClientPlanCode = "24h" | "7d" | "30d" | "90d" | "1y" | "lifetime";
type Page = "overview" | "new" | "history" | "clients" | "access" | "settings";
type ThemeId = "cyber" | "ocean" | "emerald" | "sunset" | "crimson" | "light" | "custom";
type RequestStatus = "draft" | "queued" | "running" | "awaiting_app" | "needs_human" | "completed" | "failed";

type AccessDetail = { label: string; value: string };

type AdminProfile = {
  displayName: string;
  title: string;
  bio: string;
  accent: string;
  avatarDataUrl: string;
  themeId: ThemeId;
  customAccent: string;
  motionEnabled: boolean;
};

type AccessKeyItem = {
  id: string;
  prefix: string;
  label: string;
  createdBy: string;
  createdAt: string;
  expiresAt: string | null;
  redeemedAt: string | null;
  redeemedBy: string | null;
  revokedAt: string | null;
  status: "active" | "used" | "expired" | "revoked";
  planCode?: ClientPlanCode;
};

type ManagedUserItem = {
  username: string;
  role: "admin" | "user";
  status: "active" | "disabled";
  createdAt: string;
  lastLoginAt: string | null;
  avatarDataUrl?: string;
  avatarAccent?: string;
};

type ClientItem = ManagedUserItem & {
  planCode: ClientPlanCode;
  planExpiresAt: string | null;
  planStatus: "active" | "expired";
};

type SavedAccount = {
  username: string;
  role: "owner" | "admin" | "user";
  remember: boolean;
  expiresAt: number;
  isActive: boolean;
};

const CLIENT_PLANS: { code: ClientPlanCode; label: string }[] = [
  { code: "24h", label: "24 horas" },
  { code: "7d", label: "7 dias" },
  { code: "30d", label: "30 dias" },
  { code: "90d", label: "90 dias" },
  { code: "1y", label: "1 ano" },
  { code: "lifetime", label: "Vitalício" },
];

const REMEMBERED_LOGIN_KEY = "iptvflow.remembered-username.v1";

function readRememberedUsername(): string {
  try {
    return typeof window !== "undefined"
      ? window.localStorage.getItem(REMEMBERED_LOGIN_KEY) || ""
      : "";
  } catch {
    return "";
  }
}

function saveRememberedUsername(username: string, remember: boolean) {
  try {
    if (typeof window === "undefined") return;
    if (remember) window.localStorage.setItem(REMEMBERED_LOGIN_KEY, username);
    else window.localStorage.removeItem(REMEMBERED_LOGIN_KEY);
  } catch {
    // A sessão segura continua funcionando mesmo se o navegador bloquear o armazenamento local.
  }
}

function clientPlanLabel(code?: string): string {
  return CLIENT_PLANS.find((plan) => plan.code === code)?.label || "Vitalício";
}

const PROFILE_STORAGE_KEY = "iptvflow.admin-profile.v1";

function getProfileStorageKey(username: string) {
  return username.toLowerCase() === "1joaodev"
    ? PROFILE_STORAGE_KEY
    : PROFILE_STORAGE_KEY + "." + username.toLowerCase();
}

function createDefaultAdminProfile(username = "1joaodev", role: "admin" | "user" = "admin"): AdminProfile {
  const isOwnerAccount = username.toLowerCase() === "1joaodev";
  return {
    ...DEFAULT_ADMIN_PROFILE,
    displayName: isOwnerAccount ? DEFAULT_ADMIN_PROFILE.displayName : username,
    title: role === "admin" ? (isOwnerAccount ? "Proprietário" : "Administrador") : "Usuário",
    bio: role === "admin" ? DEFAULT_ADMIN_PROFILE.bio : "",
    avatarDataUrl: "",
  };
}

function getPasswordPolicy(password: string) {
  const checks = {
    length: Array.from(password).length >= 8,
    uppercase: /\p{Lu}/u.test(password),
    number: /\p{N}/u.test(password),
    symbol: /[^\p{L}\p{N}\s]/u.test(password),
    lowercase: /\p{Ll}/u.test(password),
    long: Array.from(password).length >= 12,
  };
  const valid = checks.length && checks.uppercase && checks.number && checks.symbol;
  const strength = !password ? "empty" : !valid ? "weak" : checks.long && checks.lowercase ? "strong" : "medium";
  return { valid, strength, checks };
}
const DEFAULT_ADMIN_PROFILE: AdminProfile = {
  displayName: "João | Dev",
  title: "Proprietário",
  bio: "Criador e administrador do IPTV Flow.",
  accent: "#8b6bfa",
  avatarDataUrl: "",
  themeId: "cyber",
  customAccent: "#8b6bfa",
  motionEnabled: true,
};
const PROFILE_ACCENTS = [
  { value: "#8b6bfa", label: "Violeta" },
  { value: "#24b9d6", label: "Ciano" },
  { value: "#3d83f6", label: "Azul" },
  { value: "#d45be8", label: "Magenta" },
  { value: "#32b889", label: "Verde" },
  { value: "#e5a94f", label: "Âmbar" },
];
const THEME_OPTIONS: { id: Exclude<ThemeId, "custom">; label: string; description: string }[] = [
  { id: "cyber", label: "Cyber Violet", description: "O visual original do IPTV Flow" },
  { id: "ocean", label: "Ocean Blue", description: "Azul e ciano tecnológico" },
  { id: "emerald", label: "Emerald", description: "Verde moderno e elegante" },
  { id: "sunset", label: "Sunset", description: "Âmbar e laranja vibrantes" },
  { id: "crimson", label: "Crimson", description: "Vermelho e rosa sofisticados" },
  { id: "light", label: "Light", description: "Visual claro e minimalista" },
];

type TestRequest = {
  id: string;
  customerName: string;
  contact: string;
  device: string;
  brand: string;
  status: RequestStatus;
  createdAt: string;
  source?: "assisted";
  username?: string;
  password?: string;
  code?: string;
  duration?: string;
  resultTitle?: string;
  accessDetails?: AccessDetail[];
  recommendedApp?: string;
  appGuideUrl?: string;
  appInstalled?: boolean;
  chatOptions?: string[];
  message?: string;
  captchaRequired?: boolean;
  captchaView?: { image: string; width: number; height: number; offsetX?: number; offsetY?: number };
  captchaViewError?: string;
};

const DEVICE_OPTIONS = [
  { value: "Smart TV", detail: "Samsung, LG e outras", icon: Tv },
  { value: "Android TV", detail: "TV com Android", icon: Monitor },
  { value: "Roku TV", detail: "Sistema Roku", icon: Tv },
  { value: "TV Box", detail: "Box Android", icon: Box },
  { value: "Celular Android", detail: "Smartphone Android", icon: Smartphone },
  { value: "iPhone / iPad", detail: "Apple iOS / iPadOS", icon: Tablet },
  { value: "Computador", detail: "PC ou notebook", icon: Laptop },
  { value: "Fire Stick", detail: "Amazon Fire TV", icon: RadioTower },
  { value: "Xbox", detail: "Console Xbox", icon: Gamepad2 },
] as const;

const ASSISTED_FIELDS = ["Código de acesso", "Usuário", "Senha", "Servidor", "Lista M3U", "Link de acesso", "MAC", "PIN", "Chave"] as const;
const FUTEX_OFFICIAL_URL = "https://futex.com.br/teste/";
const emptyAssistedFields = (): AccessDetail[] => [{ label: "Código de acesso", value: "" }];
const emptyTestForm = () => ({ customerName: "", contact: "", device: "", brand: "", brandOther: "" });

const BRAND_OPTIONS = ["Samsung", "LG", "TCL", "Sony", "Philips", "Panasonic", "Philco", "AOC", "Roku", "Outra"];
const DEVICE_BRAND_DEFAULTS: Record<string, string> = {
  "iPhone / iPad": "Apple",
  "Roku TV": "Roku",
  "Fire Stick": "Amazon",
  Xbox: "Microsoft",
};
const DEVICES_WITHOUT_BRAND = new Set(["iPhone / iPad", "Computador", "Roku TV", "Fire Stick", "Xbox"]);

function FlowMark({ size = 32 }: { size?: number }) {
  return (
    <svg width={size} height={size} viewBox="0 0 48 48" fill="none" aria-hidden="true">
      <defs>
        <linearGradient id="flow-mark-gradient" x1="7" y1="7" x2="42" y2="41" gradientUnits="userSpaceOnUse">
          <stop stopColor="#C04DFF" />
          <stop offset=".52" stopColor="#853BFF" />
          <stop offset="1" stopColor="#00B9F2" />
        </linearGradient>
      </defs>
      <path d="M15.1 5.9 38.2 19.2c4.2 2.4 4.2 7.2 0 9.6L15.1 42.1C10.8 44.6 6 42.1 6 37.2V10.8c0-4.9 4.8-7.4 9.1-4.9Z" fill="url(#flow-mark-gradient)" />
      <path d="m19 16.2 12.4 7.1c.7.4.7 1.1 0 1.5L19 31.9c-.8.5-1.7 0-1.7-.9V17.1c0-.9.9-1.4 1.7-.9Z" fill="#120D20" />
      <path d="M12 7.4c-2.5 1.2-3.7 3.2-3.7 6v21.2c0 3.1 1.6 5.2 4.1 6" stroke="#E8D9FF" strokeOpacity=".35" strokeWidth="1.2" strokeLinecap="round" />
    </svg>
  );
}

function getProfileInitials(name: string) {
  const parts = name.split(/[|\s]+/).filter(Boolean);
  return parts.slice(0, 2).map((part) => Array.from(part)[0]?.toUpperCase() || "").join("") || "JD";
}

function readAdminProfile(username = "1joaodev", role: "admin" | "user" = "admin"): AdminProfile {
  try {
    const raw = window.localStorage.getItem(getProfileStorageKey(username));
    if (!raw) return createDefaultAdminProfile(username, role);
    const saved = JSON.parse(raw) as Partial<AdminProfile>;
    const accent = PROFILE_ACCENTS.some((item) => item.value === saved.accent)
      ? saved.accent as string
      : DEFAULT_ADMIN_PROFILE.accent;
    const avatarDataUrl = typeof saved.avatarDataUrl === "string"
      && saved.avatarDataUrl.length <= 180_000
      && /^data:image\/jpeg;base64,/.test(saved.avatarDataUrl)
      ? saved.avatarDataUrl
      : "";
    return {
      displayName: typeof saved.displayName === "string" ? saved.displayName.slice(0, 40) : DEFAULT_ADMIN_PROFILE.displayName,
      title: typeof saved.title === "string" ? saved.title.slice(0, 40) : DEFAULT_ADMIN_PROFILE.title,
      bio: typeof saved.bio === "string" ? saved.bio.slice(0, 140) : DEFAULT_ADMIN_PROFILE.bio,
      accent,
      avatarDataUrl,
      themeId: saved.themeId === "custom" || THEME_OPTIONS.some((theme) => theme.id === saved.themeId)
        ? saved.themeId as ThemeId
        : DEFAULT_ADMIN_PROFILE.themeId,
      customAccent: typeof saved.customAccent === "string" && /^#[0-9a-f]{6}$/i.test(saved.customAccent)
        ? saved.customAccent
        : DEFAULT_ADMIN_PROFILE.customAccent,
      motionEnabled: saved.motionEnabled !== false,
    };
  } catch {
    return createDefaultAdminProfile(username, role);
  }
}

function normalizeProfilePreferences(saved: Partial<AdminProfile>, username: string, role: "admin" | "user"): AdminProfile {
  const defaults = createDefaultAdminProfile(username, role);
  const themeId = saved.themeId === "custom" || THEME_OPTIONS.some((theme) => theme.id === saved.themeId)
    ? saved.themeId as ThemeId
    : defaults.themeId;
  const customAccent = typeof saved.customAccent === "string" && /^#[0-9a-f]{6}$/i.test(saved.customAccent)
    ? saved.customAccent
    : defaults.customAccent;
  return {
    ...defaults,
    ...saved,
    themeId,
    customAccent,
    motionEnabled: saved.motionEnabled !== false,
  };
}

function ProfileAvatar({ profile, className }: { profile: AdminProfile; className: string }) {
  return (
    <div
      className={className}
      style={{
        background: profile.avatarDataUrl ? undefined : `linear-gradient(145deg, ${profile.accent}, #17182a)`,
        borderColor: profile.accent,
      }}
      role="img"
      aria-label={profile.displayName}
    >
      {profile.avatarDataUrl ? <img src={profile.avatarDataUrl} alt="" /> : getProfileInitials(profile.displayName)}
    </div>
  );
}

function formatPhone(value: string) {
  const digits = value.replace(/\D/g, "").slice(0, 11);
  if (digits.length <= 2) return digits ? "(" + digits : "";
  if (digits.length <= 7) return "(" + digits.slice(0, 2) + ") " + digits.slice(2);
  return "(" + digits.slice(0, 2) + ") " + digits.slice(2, 7) + "-" + digits.slice(7);
}

function formatDate(value: string) {
  return new Intl.DateTimeFormat("pt-BR", {
    day: "2-digit",
    month: "short",
    hour: "2-digit",
    minute: "2-digit",
  }).format(new Date(value));
}

const SERVER_REQUEST_STATUSES = new Set<RequestStatus>(["queued", "running", "awaiting_app", "needs_human", "completed", "failed"]);

async function readTestRequestResponse(response: Response, expectedId?: string): Promise<TestRequest> {
  const result = await response.json().catch(() => null);
  if (!response.ok) {
    throw new Error(typeof result?.message === "string" ? result.message : "Não foi possível receber o status do serviço (HTTP " + response.status + ").");
  }
  if (!result || typeof result.id !== "string"
    || !/^[0-9a-f]{8}-(?:[0-9a-f]{4}-){3}[0-9a-f]{12}$/i.test(result.id)
    || (expectedId && result.id !== expectedId)
    || !SERVER_REQUEST_STATUSES.has(result.status)) {
    throw new Error("O serviço retornou uma solicitação inválida. Confira o histórico antes de gerar outro teste.");
  }
  return result as TestRequest;
}

function statusLabel(status: RequestStatus) {
  const labels: Record<RequestStatus, string> = {
    draft: "Rascunho",
    queued: "Na fila",
    running: "Em execução",
    awaiting_app: "Instalar aplicativo",
    needs_human: "Ação manual necessária",
    completed: "Concluído",
    failed: "Falhou",
  };
  return labels[status];
}

const ACCESS_DETAIL_LABELS = /^(?:c[oó]digo(?: de acesso| uniplay| de ativa[cç][aã]o)?|usu[aá]rio|login|senha|password|url(?: de acesso| do servidor| do portal| do player)?|server url|portal url|servidor|server|host|portal|dns|mac(?: address)?|pin|playlist|lista m3u|m3u(?: url)?|device id|device key|client id|account id|token|key|chave|serial|porta|username|e-?mail|email|link(?: de acesso| do teste)?|endereço(?: do servidor| do portal)?|endereco(?: do servidor| do portal)?|xtream codes|dados de acesso|duração|duracao|validade|expiração|expiracao)$/i;
const CREDENTIAL_DETAIL_LABELS = /^(?:c[oó]digo(?: de acesso| uniplay| de ativa[cç][aã]o)?|usu[aá]rio|login|senha|password|url(?: de acesso| do servidor| do portal| do player)?|server url|portal url|servidor|server|host|portal|dns|mac(?: address)?|pin|playlist|lista m3u|m3u(?: url)?|device id|device key|client id|account id|token|key|chave|serial|porta|username|e-?mail|email|link(?: de acesso| do teste)?|endereço(?: do servidor| do portal)?|endereco(?: do servidor| do portal)?|xtream codes|dados de acesso)$/i;

function isHttpUrl(value?: string): boolean {
  if (!value) return false;
  try {
    const url = new URL(value.trim());
    return (url.protocol === "http:" || url.protocol === "https:") && Boolean(url.hostname);
  } catch {
    return false;
  }
}

function isUsableAccessDetail(item: AccessDetail): boolean {
  if (!item || typeof item.label !== "string" || typeof item.value !== "string" || !item.value.trim()) return false;
  const label = item.label.trim();
  const value = item.value.trim();
  if (!ACCESS_DETAIL_LABELS.test(label)) return false;
  if (/^dados de acesso$/i.test(label)) return isHttpUrl(value);
  if (/^(?:duração|duracao|validade|expiração|expiracao)$/i.test(label)) {
    return /^[0-9]{1,3}\s*(?:horas?|h|minutos?|min|dias?)$/i.test(value);
  }
  return !/se precisar de ajuda|qualquer dúvida|qualquer duvida|é só chamar|e so chamar/i.test(value);
}

function getAccessDetails(request: TestRequest): AccessDetail[] {
  const details: AccessDetail[] = Array.isArray(request.accessDetails) && request.accessDetails.length > 0
    ? request.accessDetails
    : [
        request.code ? { label: "Código Uniplay", value: request.code } : null,
        request.username ? { label: "Usuário", value: request.username } : null,
        request.password ? { label: "Senha", value: request.password } : null,
      ].filter((item): item is AccessDetail => item !== null);
  return details.filter(isUsableAccessDetail);
}

function hasTestResult(request: TestRequest): boolean {
  return getAccessDetails(request).some((detail) => CREDENTIAL_DETAIL_LABELS.test(detail.label));
}

function normalizeTestRequest(request: TestRequest): TestRequest {
  const cloudflarePending = request.status === "needs_human"
    && /cloudflare|verifica[cç][aã]o humana/i.test(String(request.message || ""));
  if (cloudflarePending && request.captchaRequired !== true) {
    request = { ...request, captchaRequired: true };
  }
  if (request.status !== "completed" || hasTestResult(request)) return request;
  return {
    ...request,
    status: "needs_human",
    message: request.device === "Computador"
      ? "A FUTEX sinalizou a conclusão, mas não retornou usuário, senha, servidor ou playlist válidos. Ainda não existe um endereço para acessar o IPTV pelo computador. Gere um novo teste para tentar novamente."
      : "A FUTEX sinalizou a conclusão, mas não retornou credenciais de acesso válidas. Gere um novo teste para tentar novamente.",
  };
}

type PcAccessGuideData = {
  title: string;
  description: string;
  portalUrl?: string;
};

function getPcAccessGuide(request: TestRequest): PcAccessGuideData | null {
  if (request.device !== "Computador") return null;
  const details = getAccessDetails(request);
  const find = (pattern: RegExp) => details.find((detail) => pattern.test(detail.label));
  const server = find(/servidor|server|portal|dns|url|endereço|endereco|link|dados de acesso/i);
  const username = find(/usuário|username|login/i);
  const password = find(/senha|password/i);
  const playlist = find(/m3u|playlist|lista/i);
  const code = find(/código|codigo|pin/i);
  const portalUrl = server && isHttpUrl(server.value) ? server.value : undefined;

  if (server && username && password) {
    return {
      title: "Acessar o IPTV pelo computador",
      description: "Abra o player IPTV indicado pela FUTEX no Windows. Selecione login por Xtream Codes/API ou Servidor + Usuário + Senha e preencha com os dados exibidos acima.",
      portalUrl,
    };
  }
  if (playlist) {
    return {
      title: "Acessar o IPTV pelo computador",
      description: "No Windows, abra o VLC ou o player IPTV indicado pela FUTEX. Escolha adicionar playlist por URL ou abrir fluxo de rede e cole o endereço M3U exibido acima.",
    };
  }
  if (code) {
    return {
      title: "Acessar o IPTV pelo computador",
      description: "Abra o aplicativo indicado pela FUTEX no Windows e informe o código Uniplay/PIN no campo de ativação. O código sozinho não é um endereço de site para abrir no navegador.",
    };
  }
  if (server) {
    return {
      title: "Acessar o IPTV pelo computador",
      description: "Este é o endereço de servidor ou portal retornado pela FUTEX. Se for um portal web, abra-o no navegador; se for um servidor IPTV, informe-o no player compatível junto com os outros dados de acesso.",
      portalUrl,
    };
  }
  return {
    title: "Acessar o IPTV pelo computador",
    description: request.recommendedApp
      ? `Abra ${request.recommendedApp} no Windows e use os dados de acesso exibidos acima.`
      : "Abra o player IPTV indicado pela FUTEX no Windows e escolha o método de login compatível com os campos exibidos acima.",
  };
}

function PcAccessGuide({ request }: { request: TestRequest }) {
  const guide = getPcAccessGuide(request);
  if (!guide) return null;
  return (
    <div className="info-card pc-access-guide">
      <div className="info-card-icon"><Laptop size={18} /></div>
      <div>
        <strong>{guide.title}</strong>
        <p>{guide.description}</p>
        {guide.portalUrl && <a className="text-button" href={guide.portalUrl} target="_blank" rel="noreferrer">Abrir endereço do teste</a>}
        {request.appGuideUrl && isHttpUrl(request.appGuideUrl) && <a className="text-button" href={request.appGuideUrl} target="_blank" rel="noreferrer">Ver tutorial do aplicativo</a>}
      </div>
    </div>
  );
}

function StatusPill({ status }: { status: RequestStatus }) {
  return (
    <span className={"status-pill status-" + status}>
      <i />
      {statusLabel(status)}
    </span>
  );
}

function App() {
  const [page, setPage] = useState<Page>("overview");
  const [pageTransitioning, setPageTransitioning] = useState(false);
  const [requests, setRequests] = useState<TestRequest[]>([]);
  const [authState, setAuthState] = useState<"checking" | "authenticated" | "unauthenticated">("checking");
  const [adminUsername, setAdminUsername] = useState("1joaodev");
  const [userRole, setUserRole] = useState<"admin" | "user">("admin");
  const [isOwner, setIsOwner] = useState(false);
  const [accessKeys, setAccessKeys] = useState<AccessKeyItem[]>([]);
  const [accessKeysLoading, setAccessKeysLoading] = useState(false);
  const [keyLabel, setKeyLabel] = useState("");
  const [keyExpiry, setKeyExpiry] = useState("30");
  const [keyPlan, setKeyPlan] = useState<ClientPlanCode>("30d");
  const [clients, setClients] = useState<ClientItem[]>([]);
  const [clientsLoading, setClientsLoading] = useState(false);
  const [clientPlanDrafts, setClientPlanDrafts] = useState<Record<string, ClientPlanCode>>({});
  const [clientActionLoading, setClientActionLoading] = useState("");
  const [keySubmitting, setKeySubmitting] = useState(false);
  const [generatedKey, setGeneratedKey] = useState("");
  const [managedUsers, setManagedUsers] = useState<ManagedUserItem[]>([]);
  const [managedUsersLoading, setManagedUsersLoading] = useState(false);
  const [userActionLoading, setUserActionLoading] = useState("");
  const [authMode, setAuthMode] = useState<"login" | "register">("login");
  const [loginUsername, setLoginUsername] = useState(() => readRememberedUsername() || "1joaodev");
  const [rememberLogin, setRememberLogin] = useState(() => Boolean(readRememberedUsername()));
  const [profile, setProfile] = useState<AdminProfile>(() => readAdminProfile());
  const [profileDraft, setProfileDraft] = useState<AdminProfile>(() => readAdminProfile());
  const [profileSaving, setProfileSaving] = useState(false);
  const [loginPassword, setLoginPassword] = useState("");
  const [registerUsername, setRegisterUsername] = useState("");
  const [registerLicenseKey, setRegisterLicenseKey] = useState("");
  const [registerPassword, setRegisterPassword] = useState("");
  const [registerPasswordConfirm, setRegisterPasswordConfirm] = useState("");
  const [passwordCurrent, setPasswordCurrent] = useState("");
  const [passwordNew, setPasswordNew] = useState("");
  const [passwordConfirm, setPasswordConfirm] = useState("");
  const [passwordSubmitting, setPasswordSubmitting] = useState(false);
  const [loginError, setLoginError] = useState("");
  const [loginSubmitting, setLoginSubmitting] = useState(false);
  const [searchTerm, setSearchTerm] = useState("");
  const [toast, setToast] = useState("");
  const [mobileMenuOpen, setMobileMenuOpen] = useState(false);
  const [savedAccounts, setSavedAccounts] = useState<SavedAccount[]>([]);
  const [accountSwitcherOpen, setAccountSwitcherOpen] = useState(false);
  const [accountModalOpen, setAccountModalOpen] = useState(false);
  const [accountUsername, setAccountUsername] = useState("");
  const [accountPassword, setAccountPassword] = useState("");
  const [accountRemember, setAccountRemember] = useState(true);
  const [accountError, setAccountError] = useState("");
  const [accountSubmitting, setAccountSubmitting] = useState(false);
  const [accountActionUsername, setAccountActionUsername] = useState("");
  const [accountSessionVersion, setAccountSessionVersion] = useState(0);
  const [selectedRequest, setSelectedRequest] = useState<TestRequest | null>(null);
  const [submitting, setSubmitting] = useState(false);
  const [confirmingApp, setConfirmingApp] = useState(false);
  const [selectingFutexOption, setSelectingFutexOption] = useState<string | null>(null);
  const [refreshingFlow, setRefreshingFlow] = useState(false);
  const [flowPollError, setFlowPollError] = useState<{ id: string; message: string } | null>(null);
  const [workerHealth, setWorkerHealth] = useState<"checking" | "online" | "offline">("checking");
  const [workerAutomationEnabled, setWorkerAutomationEnabled] = useState(false);
  const [workerAssistedEnabled, setWorkerAssistedEnabled] = useState(false);
  const [generationMode, setGenerationMode] = useState<"automatic" | "assisted">("automatic");
  const [assistedFields, setAssistedFields] = useState<AccessDetail[]>(emptyAssistedFields);
  const [assistedPaste, setAssistedPaste] = useState("");
  const [readingClipboard, setReadingClipboard] = useState(false);
  const clipboardVersionRef = useRef(0);
  const [assistedApp, setAssistedApp] = useState("");
  const [assistedDuration, setAssistedDuration] = useState("");
  const [assistedConfirmed, setAssistedConfirmed] = useState(false);
  const assistedImportIdRef = useRef<string | null>(null);
  const assistedAccountRef = useRef(0);
  const [assistedError, setAssistedError] = useState("");

  const [diagnosingFutex, setDiagnosingFutex] = useState(false);
  const [futexDiagnostic, setFutexDiagnostic] = useState("");
  const [pushEnabled, setPushEnabled] = useState(false);
  const [pushConfigured, setPushConfigured] = useState(false);
  const [pushBusy, setPushBusy] = useState(false);
  const [flowRequest, setFlowRequest] = useState<TestRequest | null>(null);
  const [flowStage, setFlowStage] = useState<"form" | "install" | "waiting" | "result">("form");
  const [form, setForm] = useState(emptyTestForm);
  const refreshFlowInFlightRef = useRef(false);

  useEffect(() => {
    let cancelled = false;
    void loadSavedAccounts(true);
    fetch("/api/auth/session", { credentials: "same-origin", cache: "no-store" })
      .then(async (response) => {
        if (!response.ok) throw new Error("Sessão ausente.");
        return response.json();
      })
      .then((data) => {
        if (cancelled) return;
        const username = data.user?.username || "admin";
        const isOwnerAccount = data.user?.role === "owner";
        const role = data.user?.role === "user" ? "user" : "admin";
        setAdminUsername(username);
        setIsOwner(isOwnerAccount);
        setUserRole(role);
        const savedProfile = readAdminProfile(username, role);
        setProfile(savedProfile);
        setProfileDraft(savedProfile);
        setAuthState("authenticated");
        void loadSavedAccounts(true);
      })
      .catch(() => {
        if (!cancelled) setAuthState("unauthenticated");
        void loadSavedAccounts(true);
      });
    return () => { cancelled = true; };
  }, []);

  useEffect(() => {
    if (authState !== "authenticated") return;
    let cancelled = false;
    const username = adminUsername;
    const role = userRole;
    const storageKey = getProfileStorageKey(username);
    const localProfileRaw = window.localStorage.getItem(storageKey);
    const localProfile = readAdminProfile(username, role);

    const syncProfile = async () => {
      try {
        const response = await apiRequest("/api/auth/profile");
        if (!response.ok) return;
        const result = await response.json().catch(() => ({}));

        if (result.profile && typeof result.profile === "object") {
          const remoteProfile = normalizeProfilePreferences(result.profile as Partial<AdminProfile>, username, role);
          if (cancelled) return;
          window.localStorage.setItem(storageKey, JSON.stringify(remoteProfile));
          setProfile(remoteProfile);
          setProfileDraft(remoteProfile);
          return;
        }

        // Migrate an existing profile from this device the first time server sync is enabled.
        if (localProfileRaw) {
          const saveResponse = await apiRequest("/api/auth/profile", {
            method: "POST",
            body: JSON.stringify(localProfile),
          });
          if (!saveResponse.ok) return;
          const saved = await saveResponse.json().catch(() => ({}));
          const migratedProfile = normalizeProfilePreferences(
            saved.profile && typeof saved.profile === "object"
              ? saved.profile as Partial<AdminProfile>
              : localProfile,
            username,
            role,
          );
          if (cancelled) return;
          window.localStorage.setItem(storageKey, JSON.stringify(migratedProfile));
          setProfile(migratedProfile);
          setProfileDraft(migratedProfile);
        }
      } catch {
        // O perfil local continua disponível se o worker estiver temporariamente offline.
      }
    };

    void syncProfile();
    return () => { cancelled = true; };
  }, [authState, adminUsername, userRole, accountSessionVersion]);

  useEffect(() => {
    if (authState !== "authenticated") return;
    void checkWorkerHealth(true);
    void refreshHistory(true);
    void loadPushStatus();
    if (userRole === "admin") {
      void loadAccessKeys(true);
      void loadClients(true);
      if (isOwner) void loadManagedUsers(true);
    }
    const interval = window.setInterval(() => { void checkWorkerHealth(true); }, 30_000);
    return () => window.clearInterval(interval);
  }, [authState, userRole, isOwner, accountSessionVersion]);

  useEffect(() => {
    if (authState === "authenticated" && isOwner && page === "access") {
      void loadManagedUsers(true);
    }
  }, [authState, isOwner, page, accountSessionVersion]);

  useEffect(() => {
    if (!toast) return;
    const timeout = window.setTimeout(() => setToast(""), 3600);
    return () => window.clearTimeout(timeout);
  }, [toast]);

  const stats = useMemo(() => ({
    total: requests.length,
    queued: requests.filter((item) => item.status === "queued" || item.status === "running" || item.status === "draft" || item.status === "awaiting_app").length,
    completed: requests.filter((item) => item.status === "completed").length,
    failed: requests.filter((item) => item.status === "failed").length,
  }), [requests]);

  const automationReady = workerHealth === "online" && workerAutomationEnabled;

  const filteredRequests = useMemo(() => {
    const term = searchTerm.trim().toLowerCase();
    if (!term) return requests;
    return requests.filter((item) =>
      [item.customerName, item.contact, item.device, item.brand, item.id]
        .join(" ")
        .toLowerCase()
        .includes(term),
    );
  }, [requests, searchTerm]);

  function navigate(nextPage: Page) {
    if ((nextPage === "access" || nextPage === "clients") && userRole !== "admin") {
      setToast("Esta área é exclusiva para administradores.");
      return;
    }
    if (nextPage === "new" && flowStage === "result" && !submitting) {
      startNewTest();
      return;
    }
    if (nextPage === page) { setMobileMenuOpen(false); return; }
    clipboardVersionRef.current += 1;
    setReadingClipboard(false);
    setPageTransitioning(true);
    window.setTimeout(() => setPageTransitioning(false), 820);
    if (nextPage === "new") { setFlowStage("form"); setFlowRequest(null); }
    if (nextPage === "access") {
      void loadAccessKeys(true);
      if (isOwner) void loadManagedUsers(true);
    }
    if (nextPage === "clients") void loadClients(true);
    setPage(nextPage);
    setMobileMenuOpen(false);
    setSelectedRequest(null);
  }

  function apiRequest(path: string, options: RequestInit = {}) {
    const headers = new Headers(options.headers || {});
    if (options.body && !headers.has("Content-Type")) headers.set("Content-Type", "application/json");
    const requestUrl = new URL(API_BASE_URL, window.location.origin);
    requestUrl.searchParams.set("path", path);
    return fetch(requestUrl.toString(), {
      ...options,
      headers,
      credentials: "same-origin",
      cache: "no-store",
      signal: options.signal ?? AbortSignal.timeout(55_000),
    }).then((response) => {
      if (response.status === 401) {
        assistedAccountRef.current += 1;
        resetTestDraft();
        setSubmitting(false);
        setAuthState("unauthenticated");
        setLoginPassword("");
      }
      return response;
    });
  }

  async function loadSavedAccounts(silent = true): Promise<SavedAccount[]> {
    try {
      const response = await fetch("/api/auth/accounts", {
        credentials: "same-origin",
        cache: "no-store",
      });
      const result = await response.json().catch(() => ({}));
      if (!response.ok) throw new Error(result.message || "Não foi possível carregar as contas salvas.");
      const items = Array.isArray(result.items) ? result.items as SavedAccount[] : [];
      setSavedAccounts(items);
      return items;
    } catch (error) {
      if (!silent) setToast(error instanceof Error ? error.message : "Falha ao carregar as contas salvas.");
      return savedAccounts;
    }
  }

  function applyAuthenticatedUser(username: string, role: "owner" | "admin" | "user") {
    const isOwnerAccount = role === "owner";
    const normalizedRole = role === "user" ? "user" : "admin";
    setAdminUsername(username);
    setIsOwner(isOwnerAccount);
    setUserRole(normalizedRole);
    const savedProfile = readAdminProfile(username, normalizedRole);
    setProfile(savedProfile);
    setProfileDraft(savedProfile);
    setAuthState("authenticated");
    setAccountSessionVersion((version) => version + 1);
    setPage("overview");
    setMobileMenuOpen(false);
    setAccountSwitcherOpen(false);
  }

  function clearAssistedDraft() {
    clipboardVersionRef.current += 1;
    setAssistedPaste("");
    setReadingClipboard(false);
    setAssistedFields(emptyAssistedFields());
    setAssistedApp("");
    setAssistedDuration("");
    setAssistedConfirmed(false);
    setAssistedError("");
    assistedImportIdRef.current = null;
  }

  // A new registration must never inherit another client's form or credentials.
  function resetTestDraft() {
    setForm(emptyTestForm());
    clearAssistedDraft();
    setFlowPollError(null);
    setFlowRequest(null);
    setFlowStage("form");
    setSelectedRequest(null);
  }

  function startNewTest() {
    if (submitting || readingClipboard) return;
    resetTestDraft();
    setPage("new");
    setMobileMenuOpen(false);
  }

  function clearAccountWorkspace() {
    assistedAccountRef.current += 1;
    resetTestDraft();
    setGenerationMode("automatic");
    setSubmitting(false);
    setRequests([]);
    setAccessKeys([]);
    setManagedUsers([]);
    setClients([]);
    setClientPlanDrafts({});
    setGeneratedKey("");
    setSearchTerm("");
  }

  async function handleAddAccount(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (accountSubmitting || !accountUsername.trim() || !accountPassword) return;
    setAccountSubmitting(true);
    setAccountError("");
    try {
      const response = await fetch("/api/auth/login", {
        method: "POST",
        credentials: "same-origin",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          username: accountUsername.trim(),
          password: accountPassword,
          rememberMe: accountRemember,
        }),
        cache: "no-store",
      });
      const result = await response.json().catch(() => ({}));
      if (!response.ok || result.authenticated !== true || !result.user) {
        throw new Error(result.message || "Não foi possível adicionar esta conta.");
      }
      clearAccountWorkspace();
      applyAuthenticatedUser(result.user.username, result.user.role);
      setAccountModalOpen(false);
      setAccountUsername("");
      setAccountPassword("");
      setAccountError("");
      await loadSavedAccounts(true);
      setToast("Conta @" + result.user.username + " adicionada e selecionada.");
    } catch (error) {
      setAccountError(error instanceof Error ? error.message : "Falha ao adicionar a conta.");
    } finally {
      setAccountSubmitting(false);
    }
  }

  async function handleSwitchAccount(username: string, force = false) {
    if (!username || (accountActionUsername && !force)) return;
    if (username === adminUsername && authState === "authenticated") {
      setAccountSwitcherOpen(false);
      return;
    }
    setAccountActionUsername(username);
    try {
      const response = await fetch("/api/auth/switch-account", {
        method: "POST",
        credentials: "same-origin",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ username }),
        cache: "no-store",
      });
      const result = await response.json().catch(() => ({}));
      if (!response.ok || result.authenticated !== true || !result.user) {
        throw new Error(result.message || "Não foi possível alternar para esta conta.");
      }
      clearAccountWorkspace();
      setAuthState("checking");
      applyAuthenticatedUser(result.user.username, result.user.role);
      setAccountSwitcherOpen(false);
      await loadSavedAccounts(true);
      setToast("Agora você está usando @" + result.user.username + ".");
    } catch (error) {
      setToast(error instanceof Error ? error.message : "Falha ao alternar de conta.");
      await loadSavedAccounts(true);
    } finally {
      setAccountActionUsername("");
    }
  }

  async function handleRemoveSavedAccount(username: string) {
    if (!username || accountActionUsername) return;
    const wasActive = authState === "authenticated" && username === adminUsername;
    setAccountActionUsername(username);
    try {
      const response = await fetch("/api/auth/accounts", {
        method: "DELETE",
        credentials: "same-origin",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ username }),
        cache: "no-store",
      });
      const result = await response.json().catch(() => ({}));
      if (!response.ok) throw new Error(result.message || "Não foi possível remover esta conta.");
      const remaining = await loadSavedAccounts(true);
      setAccountSwitcherOpen(false);
      if (wasActive) {
        if (remaining.length > 0) {
          await handleSwitchAccount(remaining[0].username, true);
        } else {
          clearAccountWorkspace();
          setAuthState("unauthenticated");
          setIsOwner(false);
          setUserRole("admin");
        }
      } else {
        setToast("Conta @" + username + " removida deste dispositivo.");
      }
    } catch (error) {
      setToast(error instanceof Error ? error.message : "Falha ao remover a conta.");
    } finally {
      setAccountActionUsername("");
    }
  }

  async function handleLogin(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (loginSubmitting) return;
    setLoginSubmitting(true);
    setLoginError("");
    try {
      const response = await fetch("/api/auth/login", {
        method: "POST",
        credentials: "same-origin",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ username: loginUsername.trim(), password: loginPassword, rememberMe: rememberLogin }),
        cache: "no-store",
      });
      const result = await response.json().catch(() => ({}));
      if (!response.ok) throw new Error(result.message || "Não foi possível autenticar.");
      const username = result.user?.username || loginUsername.trim() || "admin";
      saveRememberedUsername(username, rememberLogin);
      applyAuthenticatedUser(username, result.user?.role === "owner" ? "owner" : result.user?.role === "admin" ? "admin" : "user");
      setLoginPassword("");
      await loadSavedAccounts(true);
    } catch (error) {
      setLoginError(error instanceof Error ? error.message : "Falha ao entrar. Tente novamente.");
    } finally {
      setLoginSubmitting(false);
    }
  }

  async function handleRegister(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (loginSubmitting) return;
    const policy = getPasswordPolicy(registerPassword);
    if (!policy.valid) {
      setLoginError("A senha precisa ter no mínimo 8 caracteres, uma letra maiúscula, um número e um símbolo.");
      return;
    }
    if (registerPassword !== registerPasswordConfirm) {
      setLoginError("As senhas não coincidem.");
      return;
    }
    if (!registerLicenseKey.trim()) {
      setLoginError("Informe sua chave de acesso do IPTV Flow.");
      return;
    }
    setLoginSubmitting(true);
    setLoginError("");
    try {
      const response = await fetch("/api/auth/register", {
        method: "POST",
        credentials: "same-origin",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          username: registerUsername.trim(),
          password: registerPassword,
          accessKey: registerLicenseKey.trim(),
        }),
        cache: "no-store",
      });
      const result = await response.json().catch(() => ({}));
      if (!response.ok) throw new Error(result.message || "Não foi possível criar a conta.");
      const username = result.user?.username || registerUsername.trim().toLowerCase();
      applyAuthenticatedUser(username, "user");
      setRegisterPassword("");
      setRegisterPasswordConfirm("");
      setPasswordCurrent("");
      setPasswordNew("");
      setPasswordConfirm("");
      setRegisterLicenseKey("");
      await loadSavedAccounts(true);
    } catch (error) {
      setLoginError(error instanceof Error ? error.message : "Falha ao criar conta. Tente novamente.");
    } finally {
      setLoginSubmitting(false);
    }
  }

  async function handleChangePassword(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (passwordSubmitting) return;

    const policy = getPasswordPolicy(passwordNew);
    if (!passwordCurrent) {
      setToast("Informe sua senha atual.");
      return;
    }
    if (!policy.valid) {
      setToast("A nova senha precisa ter no mínimo 8 caracteres, uma letra maiúscula, um número e um símbolo.");
      return;
    }
    if (passwordNew !== passwordConfirm) {
      setToast("A confirmação não corresponde à nova senha.");
      return;
    }
    if (passwordCurrent === passwordNew) {
      setToast("A nova senha precisa ser diferente da senha atual.");
      return;
    }

    setPasswordSubmitting(true);
    try {
      const response = await fetch("/api/auth/password", {
        method: "POST",
        credentials: "same-origin",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          currentPassword: passwordCurrent,
          newPassword: passwordNew,
        }),
        cache: "no-store",
      });
      const result = await response.json().catch(() => ({}));
      if (!response.ok) throw new Error(result.message || "Não foi possível alterar a senha.");
      setPasswordCurrent("");
      setPasswordNew("");
      setPasswordConfirm("");
      setToast("Senha alterada com sucesso.");
    } catch (error) {
      setToast(error instanceof Error ? error.message : "Falha ao alterar a senha. Tente novamente.");
    } finally {
      setPasswordSubmitting(false);
    }
  }

  async function handleLogout() {
    assistedAccountRef.current += 1;
    resetTestDraft();
    setGenerationMode("automatic");
    setSubmitting(false);
    try {
      await fetch("/api/auth/logout", {
        method: "POST",
        credentials: "same-origin",
        headers: { "Content-Type": "application/json" },
        cache: "no-store",
      });
    } finally {
      await loadSavedAccounts(true);
      setRequests([]);
      setSelectedRequest(null);
      setFlowRequest(null);
      setLoginPassword("");
      setRegisterPassword("");
      setRegisterPasswordConfirm("");
      setPasswordCurrent("");
      setPasswordNew("");
      setPasswordConfirm("");
      setRegisterLicenseKey("");
      setLoginError("");
      setAuthMode("login");
      setUserRole("admin");
      setIsOwner(false);
      setAccessKeys([]);
      setManagedUsers([]);
      setClients([]);
      setClientPlanDrafts({});
      setGeneratedKey("");
      setAuthState("unauthenticated");
    }
  }

  function handleAvatarUpload(event: ChangeEvent<HTMLInputElement>) {
    const input = event.currentTarget;
    const file = input.files?.[0];
    input.value = "";
    if (!file) return;
    if (!["image/jpeg", "image/png", "image/webp"].includes(file.type)) {
      setToast("Escolha uma imagem JPG, PNG ou WebP.");
      return;
    }
    if (file.size > 5 * 1024 * 1024) {
      setToast("A foto deve ter no máximo 5 MB.");
      return;
    }

    const reader = new FileReader();
    reader.onload = () => {
      const image = new Image();
      image.onload = () => {
        const canvas = document.createElement("canvas");
        const scale = Math.min(1, 160 / Math.max(image.width, image.height));
        canvas.width = Math.max(1, Math.round(image.width * scale));
        canvas.height = Math.max(1, Math.round(image.height * scale));
        const context = canvas.getContext("2d");
        if (!context) {
          setToast("Não foi possível processar esta imagem.");
          return;
        }
        context.drawImage(image, 0, 0, canvas.width, canvas.height);
        setProfileDraft((current) => ({ ...current, avatarDataUrl: canvas.toDataURL("image/jpeg", 0.74) }));
        setToast("Foto carregada. Salve o perfil para aplicar.");
      };
      image.onerror = () => setToast("Não foi possível abrir esta imagem.");
      image.src = String(reader.result || "");
    };
    reader.onerror = () => setToast("Falha ao ler a imagem selecionada.");
    reader.readAsDataURL(file);
  }

  async function saveProfileToServer(nextProfile: AdminProfile): Promise<AdminProfile> {
    const response = await apiRequest("/api/auth/profile", {
      method: "POST",
      body: JSON.stringify(nextProfile),
    });
    const result = await response.json().catch(() => ({}));
    if (!response.ok) throw new Error(result.message || "Não foi possível sincronizar o perfil.");
    return result.profile && typeof result.profile === "object" ? result.profile as AdminProfile : nextProfile;
  }

  async function saveAppearance() {
    if (profileSaving) return;
    const appearance = {
      themeId: profileDraft.themeId || "cyber",
      customAccent: profileDraft.customAccent || "#8b6bfa",
      motionEnabled: profileDraft.motionEnabled !== false,
    };
    const nextProfile: AdminProfile = { ...profile, ...appearance };
    const storageKey = getProfileStorageKey(adminUsername);
    setProfileSaving(true);
    try {
      const savedProfile = await saveProfileToServer(nextProfile);
      window.localStorage.setItem(storageKey, JSON.stringify(savedProfile));
      setProfile(savedProfile);
      setProfileDraft((current) => ({ ...current, ...appearance }));
      setToast("Aparência salva e sincronizada com sua conta.");
    } catch (error) {
      try {
        window.localStorage.setItem(storageKey, JSON.stringify(nextProfile));
        setProfile(nextProfile);
        setProfileDraft((current) => ({ ...current, ...appearance }));
        setToast("Aparência salva neste aparelho, mas não foi sincronizada. " + (error instanceof Error ? error.message : "Verifique a conexão."));
      } catch {
        setToast("Não foi possível salvar a aparência. Verifique o armazenamento do navegador.");
      }
    } finally {
      setProfileSaving(false);
    }
  }

  async function saveProfile(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (profileSaving) return;
    const nextProfile: AdminProfile = {
      ...profileDraft,
      displayName: profileDraft.displayName.trim().slice(0, 40),
      title: profileDraft.title.trim().slice(0, 40) || "Administrador",
      bio: profileDraft.bio.trim().slice(0, 140),
    };
    if (nextProfile.displayName.length < 2) {
      setToast("Informe um nome de exibição com pelo menos 2 caracteres.");
      return;
    }

    setProfileSaving(true);
    const storageKey = getProfileStorageKey(adminUsername);
    try {
      const savedProfile = await saveProfileToServer(nextProfile);
      window.localStorage.setItem(storageKey, JSON.stringify(savedProfile));
      setProfile(savedProfile);
      setProfileDraft(savedProfile);
      setToast("Perfil atualizado e sincronizado com sua conta.");
    } catch (error) {
      try {
        window.localStorage.setItem(storageKey, JSON.stringify(nextProfile));
        setProfile(nextProfile);
        setProfileDraft(nextProfile);
        setToast("Perfil salvo neste aparelho, mas não foi sincronizado. " + (error instanceof Error ? error.message : "Verifique a conexão."));
      } catch {
        setToast("Não foi possível salvar o perfil. Libere espaço no navegador e tente novamente.");
      }
    } finally {
      setProfileSaving(false);
    }
  }

  async function resetProfile() {
    if (profileSaving) return;
    const restoredProfile = createDefaultAdminProfile(adminUsername, userRole);
    const storageKey = getProfileStorageKey(adminUsername);
    setProfileSaving(true);
    try {
      const savedProfile = await saveProfileToServer(restoredProfile);
      window.localStorage.setItem(storageKey, JSON.stringify(savedProfile));
      setProfile(savedProfile);
      setProfileDraft(savedProfile);
      setToast("Perfil restaurado e sincronizado com sua conta.");
    } catch {
      try {
        window.localStorage.setItem(storageKey, JSON.stringify(restoredProfile));
        setProfile(restoredProfile);
        setProfileDraft(restoredProfile);
        setToast("Perfil restaurado neste aparelho, mas não foi possível sincronizar.");
      } catch {
        setToast("Não foi possível restaurar o perfil neste navegador.");
      }
    } finally {
      setProfileSaving(false);
    }
  }

  async function checkWorkerHealth(silent = false) {
    try {
      const response = await apiRequest("/api/health");
      const health = await response.json().catch(() => ({}));
      if (!response.ok) throw new Error(health.message || "Worker indisponível.");
      setWorkerHealth("online");
      setWorkerAutomationEnabled(health.automationEnabled === true);
      setWorkerAssistedEnabled(health.assistedImportEnabled === true);
      if (!silent) setToast("Conexão com o worker verificada.");
    } catch (error) {
      setWorkerHealth("offline");
      setWorkerAutomationEnabled(false);
      setWorkerAssistedEnabled(false);
      if (!silent) setToast(error instanceof Error ? error.message : "Não foi possível conectar ao worker.");
    }
  }

  async function loadPushStatus() {
    try {
      const response = await apiRequest("/api/push/config");
      const result = await response.json().catch(() => ({}));
      if (!response.ok) throw new Error(result.message || "Não foi possível consultar notificações.");
      setPushConfigured(result.enabled === true);
      setPushEnabled(result.subscribed === true && "Notification" in window && Notification.permission === "granted");
    } catch {
      setPushConfigured(false);
      setPushEnabled(false);
    }
  }

  function decodeVapidKey(value: string) {
    const padding = "=".repeat((4 - value.length % 4) % 4);
    const base64 = (value + padding).replace(/-/g, "+").replace(/_/g, "/");
    return Uint8Array.from(window.atob(base64), (char) => char.charCodeAt(0));
  }

  async function enablePushNotifications() {
    if (!("serviceWorker" in navigator) || !("PushManager" in window) || !("Notification" in window)) {
      setToast("Este navegador não oferece suporte a notificações push.");
      return;
    }
    setPushBusy(true);
    try {
      const configResponse = await apiRequest("/api/push/config");
      const config = await configResponse.json().catch(() => ({}));
      if (!configResponse.ok || !config.enabled || !config.publicKey) {
        throw new Error(config.message || "As chaves VAPID ainda não foram configuradas no servidor.");
      }
      const permission = await Notification.requestPermission();
      if (permission !== "granted") throw new Error("Permissão de notificações não concedida.");
      const registration = await navigator.serviceWorker.ready;
      let subscription = await registration.pushManager.getSubscription();
      if (!subscription) {
        subscription = await registration.pushManager.subscribe({
          userVisibleOnly: true,
          applicationServerKey: decodeVapidKey(config.publicKey),
        });
      }
      const response = await apiRequest("/api/push/subscribe", {
        method: "POST",
        body: JSON.stringify({ subscription: subscription.toJSON() }),
      });
      const result = await response.json().catch(() => ({}));
      if (!response.ok) throw new Error(result.message || "Não foi possível ativar notificações.");
      setPushEnabled(true);
      setToast("Notificações ativadas neste dispositivo.");
    } catch (error) {
      setToast(error instanceof Error ? error.message : "Não foi possível ativar notificações.");
    } finally {
      setPushBusy(false);
    }
  }

  async function disablePushNotifications() {
    setPushBusy(true);
    try {
      const registration = await navigator.serviceWorker.ready;
      const subscription = await registration.pushManager.getSubscription();
      if (subscription) await subscription.unsubscribe();
      const response = await apiRequest("/api/push/unsubscribe", { method: "POST", body: JSON.stringify({}) });
      if (!response.ok) throw new Error("Não foi possível remover a inscrição no servidor.");
      setPushEnabled(false);
      setToast("Notificações desativadas neste dispositivo.");
    } catch (error) {
      setToast(error instanceof Error ? error.message : "Não foi possível desativar notificações.");
    } finally {
      setPushBusy(false);
    }
  }

  async function runFutexDiagnostic() {
    setDiagnosingFutex(true);
    setFutexDiagnostic("");
    try {
      const response = await apiRequest("/api/diagnostics/futex");
      const result = await response.json().catch(() => ({}));
      if (!response.ok) throw new Error(result.message || "Não foi possível diagnosticar a FUTEX.");
      setFutexDiagnostic(JSON.stringify(result, null, 2));
      setToast("Diagnóstico da FUTEX concluído.");
    } catch (error) {
      setToast(error instanceof Error ? error.message : "Falha no diagnóstico da FUTEX.");
    } finally {
      setDiagnosingFutex(false);
    }
  }


  function updateForm(field: keyof typeof form, value: string) {
    setForm((current) => {
      if (field === "device") {
        const hidesBrand = DEVICES_WITHOUT_BRAND.has(value);
        return {
          ...current,
          device: value,
          brand: DEVICE_BRAND_DEFAULTS[value] || (hidesBrand || current.brand === "Apple" ? "" : current.brand),
          brandOther: hidesBrand ? "" : current.brandOther,
        };
      }

      return {
        ...current,
        [field]: field === "contact" ? formatPhone(value) : value,
      };
    });
  }

  function startAssistedMode(request?: TestRequest) {
    resetTestDraft();
    if (request) {
      const brand = request.brand || "";
      const knownBrand = BRAND_OPTIONS.includes(brand);
      setForm({
        customerName: request.customerName || "",
        contact: request.contact || "",
        device: DEVICE_OPTIONS.some((option) => option.value === request.device) ? request.device : "",
        brand: knownBrand ? brand : brand ? "Outra" : "",
        brandOther: knownBrand ? "" : brand,
      });
    }
    setGenerationMode("assisted");
    setPage("new");
  }

  function addAssistedField() {
    setAssistedFields((current) => {
      const next = ASSISTED_FIELDS.find((label) => !current.some((item) => item.label === label));
      return next ? [...current, { label: next, value: "" }] : current;
    });
  }

  async function saveAssistedRequest(data: Pick<TestRequest, "customerName" | "contact" | "device" | "brand">, imported?: { accessDetails: AccessDetail[]; duration: string }) {
    if (!workerAssistedEnabled || workerHealth !== "online") {
      setAssistedError("O serviço de registro ainda está indisponível. Verifique a conexão e tente novamente.");
      return;
    }
    const accessDetails = (imported?.accessDetails ?? assistedFields).filter((field) => field.value.trim()).map((field) => ({ ...field, value: field.value.trim() }));
    if (!assistedConfirmed || !accessDetails.length) {
      setAssistedError("Informe os dados recebidos e confirme que tem autorização para registrá-los.");
      return;
    }
    setSubmitting(true);
    setAssistedError("");
    const accountVersion = assistedAccountRef.current;
    if (!assistedImportIdRef.current) assistedImportIdRef.current = crypto.randomUUID();
    try {
      const response = await apiRequest("/api/test-requests/import", {
        method: "POST",
        body: JSON.stringify({
          ...data, importId: assistedImportIdRef.current,
          accessDetails, recommendedApp: assistedApp.trim(), duration: (imported?.duration || assistedDuration).trim(),
          confirmed: assistedConfirmed,
        }),
      });
      const result = await readTestRequestResponse(response);
      if (result.source !== "assisted" || result.status !== "completed" || !hasTestResult(result)) {
        throw new Error("O servidor não confirmou o registro. Confira o histórico antes de tentar novamente.");
      }
      if (accountVersion !== assistedAccountRef.current) return;
      setRequests((current) => [result, ...current.filter((item) => item.id !== result.id)]);
      setFlowPollError(null);
      setFlowRequest(result);
      setFlowStage("result");
      setForm(emptyTestForm());
      clearAssistedDraft();
      setToast("Teste registrado no histórico.");
    } catch (error) {
      if (accountVersion !== assistedAccountRef.current) return;
      const message = error instanceof Error && !["TimeoutError", "AbortError"].includes(error.name)
        ? error.message : "O serviço demorou. Confira o histórico ou tente salvar novamente.";
      setAssistedError(message);
    } finally {
      if (accountVersion === assistedAccountRef.current) setSubmitting(false);
    }
  }

  function getRequestData() {
    const customerName = form.customerName.trim();
    const contact = form.contact.trim();
    const phoneDigits = contact.replace(/\D/g, "");
    const device = form.device;
    const requiresBrand = !DEVICES_WITHOUT_BRAND.has(device);
    const brand = DEVICE_BRAND_DEFAULTS[device] || (device === "Computador" ? "" : form.brand === "Outra" ? form.brandOther.trim() : form.brand);
    if (customerName.length < 2) throw new Error("Informe seu nome para continuar.");
    if (phoneDigits.length < 10 || phoneDigits.length > 11) throw new Error("Informe um WhatsApp válido com DDD.");
    if (!device) throw new Error("Selecione onde você vai assistir.");
    if (requiresBrand && !brand) throw new Error("Selecione a marca do aparelho.");
    return { customerName, contact, device, brand };
  }

  async function importAssistedText(text: string) {
    let imported;
    try {
      imported = parseAssistedText(text);
    } catch (error) {
      setAssistedError(error instanceof Error ? error.message : "Não foi possível importar a mensagem.");
      return;
    }
    setAssistedFields(imported.accessDetails);
    if (imported.duration) setAssistedDuration(imported.duration);
    setAssistedPaste("");
    let data;
    try {
      data = getRequestData();
    } catch (error) {
      setAssistedError("Dados importados. " + (error instanceof Error ? error.message : "Complete os dados do cliente.") + " Depois, confirme e salve o teste.");
      return;
    }
    if (!assistedConfirmed) {
      setAssistedError("Dados importados. Confirme a autorização e toque em Salvar teste no histórico.");
      return;
    }
    await saveAssistedRequest(data, imported);
  }

  async function pasteAssistedText() {
    if (readingClipboard || submitting) return;
    const version = clipboardVersionRef.current;
    setReadingClipboard(true);
    setAssistedError("");
    try {
      const text = await navigator.clipboard.readText();
      if (version !== clipboardVersionRef.current) return;
      await importAssistedText(text);
    } catch {
      if (version === clipboardVersionRef.current) {
        setAssistedError("Não consegui acessar a área de transferência. Cole a mensagem no campo abaixo e toque em Importar e salvar.");
      }
    } finally {
      if (version === clipboardVersionRef.current) setReadingClipboard(false);
    }
  }

  async function submitRequest(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (submitting || readingClipboard) return;
    let data;
    try {
      data = getRequestData();
    } catch (error) {
      setToast(error instanceof Error ? error.message : "Confira os dados do cliente.");
      return;
    }
    const { customerName, contact, device, brand } = data;
    if (generationMode === "assisted") {
      await saveAssistedRequest(data);
      return;
    }
    if (!automationReady) {
      setToast(workerHealth === "offline" ? "Worker offline. Verifique o servidor de automação." : "A automação ainda não está ativa no servidor.");
      return;
    }
    if (!API_BASE_URL) { setToast("Configure a conexão com o worker para gerar o teste."); return; }

    setSubmitting(true);
    try {
      const response = await apiRequest("/api/test-requests", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ customerName, contact, device, brand }),
      });
      const result = await readTestRequestResponse(response);
      const request = normalizeTestRequest({
        ...result,
        customerName, contact, device, brand,
        createdAt: result.createdAt || new Date().toISOString(),
      });
      setRequests((current) => [request, ...current.filter((item) => item.id !== request.id)]);
      setFlowPollError(null);
      setFlowRequest(request);
      setFlowStage(hasTestResult(request) ? "result" : request.status === "awaiting_app" && request.recommendedApp ? "install" : "waiting");
      setToast("Solicitação enviada. O IPTV Flow está processando seu teste.");
    } catch (error) {
      const message = error instanceof Error && !["TimeoutError", "AbortError"].includes(error.name)
        ? error.message : "O serviço demorou para responder. Confira o histórico antes de gerar outro teste.";
      setToast(message);
      void refreshHistory(true);
    } finally {
      setSubmitting(false);
    }
  }

  async function chooseFutexOption(option: string) {
    if (!API_BASE_URL || !flowRequest || !option) return;
    setSelectingFutexOption(option);
    try {
      const response = await apiRequest("/api/test-requests/" + encodeURIComponent(flowRequest.id) + "/chat", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ option }),
      });
      const result = await response.json().catch(() => ({}));
      if (!response.ok) throw new Error(result.message || "Não foi possível enviar a opção à FUTEX.");
      const updated = normalizeTestRequest({ ...flowRequest, ...result });
      setFlowRequest(updated);
      setRequests((current) => current.map((item) => item.id === updated.id ? updated : item));
      setToast("Opção enviada. Aguardando a próxima etapa da FUTEX.");
    } catch (error) {
      setToast(error instanceof Error ? error.message : "Falha ao selecionar a opção.");
    } finally {
      setSelectingFutexOption(null);
    }
  }

  async function confirmAppInstalled(installed: boolean) {
    if (!API_BASE_URL || !flowRequest) {
      setToast("A confirmação será habilitada quando a automação estiver conectada.");
      return;
    }
    setConfirmingApp(true);
    try {
      const response = await apiRequest("/api/test-requests/" + encodeURIComponent(flowRequest.id) + "/app-confirmation", {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ installed }),
        },
      );
      const result = await response.json().catch(() => ({}));
      if (!response.ok) throw new Error(result.message || "Não foi possível enviar a confirmação.");
      const candidate = { ...flowRequest, ...result, appInstalled: installed } as TestRequest;
      const updated = normalizeTestRequest({
        ...candidate,
        status: result.status ?? (hasTestResult(candidate) ? "completed" : installed ? "running" : "awaiting_app"),
      });
      setFlowRequest(updated);
      setRequests((current) => current.map((item) => item.id === updated.id ? updated : item));
      if (hasTestResult(updated)) {
        setFlowStage("result");
        setToast("Teste recebido. Confira os dados de acesso.");
      } else if (updated.status === "awaiting_app") {
        setFlowStage("install");
        setToast(updated.message || "Confira a orientação atualizada da FUTEX.");
      } else {
        setFlowStage("waiting");
        setToast(installed ? "Confirmação enviada. Aguardando a geração do teste." : "A FUTEX está atualizando as orientações. Aguarde.");
      }
    } catch (error) {
      setToast(error instanceof Error ? error.message : "Falha ao confirmar a instalação.");
    } finally {
      setConfirmingApp(false);
    }
  }

  async function clickCloudflareChallenge(event: ReactMouseEvent<HTMLImageElement>) {
    const cloudflarePending = flowRequest?.status === "needs_human"
      && /cloudflare|verifica[cç][aã]o humana/i.test(String(flowRequest.message || ""));
    if (!API_BASE_URL || !(flowRequest?.captchaRequired || cloudflarePending) || !flowRequest.captchaView) return;
    const image = event.currentTarget;
    const rect = image.getBoundingClientRect();
    if (!rect.width || !rect.height) return;

    // object-fit: contain pode deixar faixas vazias dentro do retângulo da imagem
    // (principalmente quando max-height limita a captura). Mapeia só a área real
    // desenhada para que o toque chegue ao ponto correto no navegador da FUTEX.
    const naturalWidth = image.naturalWidth || flowRequest.captchaView.width;
    const naturalHeight = image.naturalHeight || flowRequest.captchaView.height;
    const scale = Math.min(rect.width / naturalWidth, rect.height / naturalHeight);
    if (!Number.isFinite(scale) || scale <= 0) return;
    const renderedWidth = naturalWidth * scale;
    const renderedHeight = naturalHeight * scale;
    const renderedLeft = rect.left + (rect.width - renderedWidth) / 2;
    const renderedTop = rect.top + (rect.height - renderedHeight) / 2;
    const imageX = event.clientX - renderedLeft;
    const imageY = event.clientY - renderedTop;
    if (imageX < 0 || imageY < 0 || imageX > renderedWidth || imageY > renderedHeight) return;

    const x = Math.round((flowRequest.captchaView.offsetX || 0) + imageX / scale);
    const y = Math.round((flowRequest.captchaView.offsetY || 0) + imageY / scale);

    try {
      const response = await apiRequest("/api/test-requests/" + encodeURIComponent(flowRequest.id) + "/captcha-action", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ x, y }),
      });
      const result = await response.json().catch(() => ({}));
      if (!response.ok) throw new Error(result.message || "Não foi possível enviar o toque para a verificação.");
      setFlowRequest((current) => current ? { ...current, captchaView: undefined, captchaViewError: undefined } : current);
      setToast("Toque enviado. Conferindo a verificação do Cloudflare...");
      await new Promise((resolve) => window.setTimeout(resolve, 800));
      await refreshFlowRequest(true);
    } catch (error) {
      setToast(error instanceof Error ? error.message : "Falha ao interagir com a verificação.");
    }
  }

  async function refreshFlowRequest(silent = false) {
    if (!API_BASE_URL || !flowRequest) {
      if (!silent) setToast("A atualização ficará disponível quando a automação estiver conectada.");
      return;
    }
    if (refreshFlowInFlightRef.current) return;
    refreshFlowInFlightRef.current = true;
    if (!silent) setRefreshingFlow(true);
    try {
      const response = await apiRequest("/api/test-requests/" + encodeURIComponent(flowRequest.id));
      const result = await readTestRequestResponse(response, flowRequest.id);
      setFlowPollError((current) => current?.id === flowRequest.id ? null : current);
      const updated = normalizeTestRequest({
        ...flowRequest,
        ...result,
        captchaView: result.captchaView,
        captchaViewError: result.captchaViewError,
      });
      setFlowRequest(updated);
      setRequests((current) => current.map((item) => item.id === updated.id
        ? { ...updated, captchaView: undefined, captchaViewError: undefined }
        : item));
      if (hasTestResult(updated)) setFlowStage("result");
      else if (updated.status === "awaiting_app" && updated.recommendedApp && updated.appInstalled !== true) setFlowStage("install");
      else setFlowStage("waiting");
      if (!silent) setToast("Status atualizado.");
    } catch (error) {
      const message = error instanceof Error && !["TimeoutError", "AbortError"].includes(error.name)
        ? error.message : "O serviço demorou para responder. Consulte o status novamente.";
      setFlowPollError({ id: flowRequest.id, message });
      if (!silent) setToast(message);
    } finally {
      refreshFlowInFlightRef.current = false;
      if (!silent) setRefreshingFlow(false);
    }
  }

  useEffect(() => {
    const cloudflarePending = flowRequest?.status === "needs_human" && (
      flowRequest.captchaRequired === true
      || /cloudflare|verifica[cç][aã]o humana/i.test(flowRequest.message || "")
    );
    const normalPending = ["queued", "running", "awaiting_app"].includes(flowRequest?.status || "");
    const cloudflareNeedsImage = cloudflarePending && !flowRequest?.captchaView?.image;
    if (!API_BASE_URL || !flowRequest || !["waiting", "install"].includes(flowStage) || (!normalPending && !cloudflareNeedsImage)) return;
    // O rate limit do worker continua intacto; diminua a frequência de consultas
    // quando o cliente estiver aguardando uma resposta normal ou a instalação.
    const pollInterval = cloudflareNeedsImage ? 5_000 : flowRequest.status === "awaiting_app" ? 15_000 : 10_000;
    const interval = window.setInterval(() => { void refreshFlowRequest(true); }, pollInterval);
    return () => window.clearInterval(interval);
  }, [flowRequest?.id, flowRequest?.status, flowRequest?.captchaRequired, flowRequest?.message, flowRequest?.captchaView?.image, flowStage]);

  async function copyValue(label: string, value?: string) {
    if (!value) return;
    try {
      await navigator.clipboard.writeText(value);
      setToast(label + " copiado.");
    } catch {
      setToast("Não foi possível copiar neste dispositivo.");
    }
  }

  async function refreshHistory(silent = false) {
    try {
      const response = await apiRequest("/api/test-requests");
      if (!response.ok) throw new Error("Não foi possível atualizar o histórico.");
      const data = await response.json();
      const items = Array.isArray(data) ? data : data.items;
      if (Array.isArray(items)) {
        setRequests((current) => {
          const serverItems = (items as TestRequest[]).map(normalizeTestRequest);
          const serverIds = new Set(serverItems.map((item) => item.id));
          const localDrafts = current.filter((item) => item.status === "draft" && !serverIds.has(item.id));
          return [...serverItems, ...localDrafts];
        });
      }
      if (!silent) setToast("Histórico atualizado.");
    } catch (error) {
      if (!silent) setToast(error instanceof Error ? error.message : "Erro ao atualizar histórico.");
    }
  }

  async function loadAccessKeys(silent = false) {
    setAccessKeysLoading(true);
    try {
      const response = await fetch("/api/auth/keys", { credentials: "same-origin", cache: "no-store" });
      const data = await response.json().catch(() => ({}));
      if (!response.ok) throw new Error(data.message || "Não foi possível carregar as chaves.");
      setAccessKeys(Array.isArray(data.items) ? data.items : []);
    } catch (error) {
      if (!silent) setToast(error instanceof Error ? error.message : "Falha ao carregar as chaves.");
    } finally {
      setAccessKeysLoading(false);
    }
  }

  async function loadClients(silent = false) {
    setClientsLoading(true);
    try {
      const response = await fetch("/api/auth/clients", { credentials: "same-origin", cache: "no-store" });
      const data = await response.json().catch(() => ({}));
      if (!response.ok) throw new Error(data.message || "Não foi possível carregar os clientes.");
      const items = Array.isArray(data.items) ? data.items as ClientItem[] : [];
      setClients(items);
      setClientPlanDrafts(Object.fromEntries(items.map((item) => [item.username, item.planCode])));
    } catch (error) {
      if (!silent) setToast(error instanceof Error ? error.message : "Falha ao carregar os clientes.");
    } finally {
      setClientsLoading(false);
    }
  }

  async function updateClientPlan(username: string) {
    const planCode = clientPlanDrafts[username] || "30d";
    setClientActionLoading(username);
    try {
      const response = await fetch("/api/auth/clients", {
        method: "POST",
        credentials: "same-origin",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ username, planCode }),
        cache: "no-store",
      });
      const result = await response.json().catch(() => ({}));
      if (!response.ok) throw new Error(result.message || "Não foi possível atualizar o plano.");
      await loadClients(true);
      setToast("Plano de @" + username + " atualizado para " + clientPlanLabel(planCode) + ".");
    } catch (error) {
      setToast(error instanceof Error ? error.message : "Falha ao atualizar o plano do cliente.");
    } finally {
      setClientActionLoading("");
    }
  }

  async function loadManagedUsers(silent = false) {
    if (!isOwner) return;
    setManagedUsersLoading(true);
    try {
      const response = await fetch("/api/auth/users", { credentials: "same-origin", cache: "no-store" });
      const data = await response.json().catch(() => ({}));
      if (!response.ok) throw new Error(data.message || "Não foi possível carregar os usuários.");
      setManagedUsers(Array.isArray(data.items) ? data.items : []);
    } catch (error) {
      if (!silent) setToast(error instanceof Error ? error.message : "Falha ao carregar os usuários.");
    } finally {
      setManagedUsersLoading(false);
    }
  }

  async function generateAccessKey(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (keySubmitting) return;
    setKeySubmitting(true);
    setGeneratedKey("");
    try {
      const response = await fetch("/api/auth/keys", {
        method: "POST",
        credentials: "same-origin",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          label: keyLabel.trim(),
          expiresInDays: keyExpiry === "never" ? null : Number(keyExpiry),
          planCode: keyPlan,
        }),
        cache: "no-store",
      });
      const result = await response.json().catch(() => ({}));
      if (!response.ok) throw new Error(result.message || "Não foi possível gerar a chave.");
      setGeneratedKey(result.key || "");
      setKeyLabel("");
      await loadAccessKeys(true);
      setToast("Chave criada. Copie e guarde o código: ele não será exibido novamente.");
    } catch (error) {
      setToast(error instanceof Error ? error.message : "Falha ao gerar a chave.");
    } finally {
      setKeySubmitting(false);
    }
  }

  async function copyGeneratedKey() {
    if (!generatedKey) return;
    try {
      await navigator.clipboard.writeText(generatedKey);
      setToast("Chave copiada.");
    } catch {
      setToast("Não foi possível copiar a chave neste dispositivo.");
    }
  }

  async function revokeAccessKey(id: string) {
    if (!window.confirm("Revogar esta chave? Ela não poderá mais ser utilizada para criar uma conta.")) return;
    try {
      const response = await fetch("/api/auth/keys/revoke", {
        method: "POST",
        credentials: "same-origin",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ id }),
        cache: "no-store",
      });
      const result = await response.json().catch(() => ({}));
      if (!response.ok) throw new Error(result.message || "Não foi possível revogar a chave.");
      await loadAccessKeys(true);
      setToast("Chave revogada.");
    } catch (error) {
      setToast(error instanceof Error ? error.message : "Falha ao revogar a chave.");
    }
  }

  async function changeUserRole(username: string, role: "admin" | "user") {
    const action = role === "admin" ? "promover para administrador" : "remover as permissões administrativas de";
    if (!window.confirm("Deseja " + action + " @" + username + "?")) return;
    setUserActionLoading(username);
    try {
      const response = await fetch("/api/auth/users", {
        method: "POST",
        credentials: "same-origin",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ username, role }),
        cache: "no-store",
      });
      const result = await response.json().catch(() => ({}));
      if (!response.ok) throw new Error(result.message || "Não foi possível alterar o acesso.");
      await Promise.all([loadManagedUsers(true), loadClients(true)]);
      setToast(role === "admin" ? "Administrador autorizado." : "Permissões administrativas removidas.");
    } catch (error) {
      setToast(error instanceof Error ? error.message : "Falha ao alterar o acesso.");
    } finally {
      setUserActionLoading("");
    }
  }

  function resumeRequest(request: TestRequest) {
    const normalized = normalizeTestRequest(request);
    setFlowPollError(null);
    setGenerationMode(normalized.source === "assisted" ? "assisted" : "automatic");
    setFlowRequest(normalized);
    setFlowStage(hasTestResult(normalized) ? "result" : normalized.status === "awaiting_app" ? "install" : "waiting");
    setSelectedRequest(null);
    setPage("new");
  }

  async function copyResult(request: TestRequest) {
    const text = [
      request.recommendedApp ? "Aplicativo: " + request.recommendedApp : "",
      ...getAccessDetails(request).map((detail) => detail.label + ": " + detail.value),
      request.duration ? "Duração: " + request.duration : "",
      request.message ? "Observação: " + request.message : "",
    ].filter(Boolean).join("\n");
    if (!text) {
      setToast("Esta solicitação ainda não possui credenciais.");
      return;
    }
    try {
      await navigator.clipboard.writeText(text);
      setToast("Dados copiados.");
    } catch {
      setToast("Não foi possível copiar neste dispositivo.");
    }
  }

  const navigation = [
    { id: "overview" as const, label: "Visão geral", icon: LayoutDashboard },
    { id: "new" as const, label: "Novo teste", icon: Plus },
    { id: "history" as const, label: "Histórico", icon: History },
    ...(userRole === "admin" ? [
      { id: "clients" as const, label: "Clientes", icon: Users },
      { id: "access" as const, label: "Chaves de acesso", icon: KeyRound },
    ] : []),
    { id: "settings" as const, label: "Configurações", icon: Settings2 },
  ];
  const registerPasswordPolicy = getPasswordPolicy(registerPassword);
  const changePasswordPolicy = getPasswordPolicy(passwordNew);

  if (authState === "checking") {
    return (
      <div className="auth-screen auth-loading-screen">
        <div className="auth-loading-card">
          <div className="auth-logo"><FlowMark size={35} /></div>
          <LoaderCircle className="spin" size={20} />
          <span>Verificando sessão segura...</span>
        </div>
      </div>
    );
  }

  if (authState === "unauthenticated") {
    return (
      <div className="auth-screen">
        <div className="auth-grid" aria-hidden="true" />
        <div className="auth-orbit auth-orbit-one" aria-hidden="true" />
        <div className="auth-orbit auth-orbit-two" aria-hidden="true" />
        <div className="auth-layout">
          <section className="auth-intro">
            <div className="auth-brand">
              <div className="auth-logo"><FlowMark size={35} /></div>
              <div><strong>IPTV<span>Flow</span></strong><small>SMART TEST EXPERIENCE</small></div>
              <span className="auth-brand-status"><i /> SISTEMA ONLINE</span>
            </div>
            <div className="auth-intro-copy">
              <div className="auth-eyebrow"><ShieldCheck size={14} /> CENTRAL DE ACESSO</div>
              <h1>Seu acesso.<br /><em>Seu IPTV Flow.</em></h1>
              <p>Entre com sua conta ou ative seu acesso usando uma chave interna do IPTV Flow. Cada perfil recebe permissões próprias.</p>
            </div>
            <div className="auth-feature-list">
              <div><span><LockKeyhole size={16} /></span><div><strong>Acesso controlado</strong><small>Cadastro liberado por uma chave de uso único.</small></div></div>
              <div><span><ShieldCheck size={16} /></span><div><strong>Sessão protegida</strong><small>Cookie seguro, sem senha salva no dispositivo.</small></div></div>
              <div><span><Activity size={16} /></span><div><strong>Operação isolada</strong><small>As chaves internas permanecem no servidor.</small></div></div>
            </div>
            <div className="auth-footer-note"><span /> IPTV FLOW <i /> ADMIN CONTROL CENTER</div>
          </section>

          <section className="auth-card-wrap">
            {authMode === "login" ? (
              <form className="auth-card" onSubmit={handleLogin}>
                <div className="auth-card-heading">
                  <div className="auth-card-icon"><LockKeyhole size={20} /></div>
                  <span className="auth-card-label">LOGIN SEGURO</span>
                </div>
                <h2>Entrar no IPTV Flow</h2>
                <p className="auth-card-description">Acesse sua conta. Administradores e usuários têm permissões diferentes.</p>
                <label className="auth-field">
                  <span>Usuário</span>
                  <input type="text" value={loginUsername} onChange={(event) => setLoginUsername(event.target.value)} placeholder="Seu nome de usuário" autoComplete="username" autoCapitalize="none" spellCheck={false} maxLength={64} required />
                </label>
                <label className="auth-field">
                  <span>Senha de acesso</span>
                  <input type="password" value={loginPassword} onChange={(event) => setLoginPassword(event.target.value)} placeholder="Digite sua senha" autoComplete="current-password" maxLength={128} required />
                </label>
                <label className="auth-remember-option">
                  <input
                    type="checkbox"
                    checked={rememberLogin}
                    onChange={(event) => {
                      const checked = event.target.checked;
                      setRememberLogin(checked);
                      if (!checked) saveRememberedUsername("", false);
                    }}
                  />
                  <span className="auth-remember-check"><Check size={12} /></span>
                  <span className="auth-remember-copy"><strong>Lembrar login</strong><small>Manter conectado por até 30 dias neste dispositivo</small></span>
                </label>
                {loginError && <div className="auth-error" role="alert"><X size={15} /> {loginError}</div>}
                <button className="auth-submit" type="submit" disabled={loginSubmitting || !loginUsername.trim() || !loginPassword}>
                  {loginSubmitting ? <LoaderCircle className="spin" size={17} /> : <span>Entrar <ArrowRight size={16} /></span>}
                </button>
                <button className="auth-mode-switch" type="button" onClick={() => { setAuthMode("register"); setLoginError(""); }}>
                  Não tem uma conta? <strong>Criar conta com chave</strong>
                </button>
                <div className="auth-security-note"><ShieldCheck size={15} /><span>{rememberLogin ? "Sua senha nunca é salva. Sessão persistente por até 30 dias." : "Sua senha nunca é salva. A sessão normal dura 4 horas."}</span></div>
              </form>
            ) : (
              <form className="auth-card" onSubmit={handleRegister}>
                <div className="auth-card-heading">
                  <div className="auth-card-icon"><UserRound size={20} /></div>
                  <span className="auth-card-label">ATIVAÇÃO IPTV FLOW</span>
                </div>
                <h2>Criar minha conta</h2>
                <p className="auth-card-description">Ative seu acesso com uma chave gerada por um administrador. Contas criadas por aqui recebem nível de usuário comum.</p>
                <label className="auth-field">
                  <span>Nome de usuário</span>
                  <input type="text" value={registerUsername} onChange={(event) => setRegisterUsername(event.target.value.toLowerCase().replace(/[^a-z0-9_.-]/g, ""))} placeholder="Escolha seu usuário" autoComplete="username" autoCapitalize="none" spellCheck={false} minLength={3} maxLength={32} pattern="[a-z0-9_.-]{3,32}" required />
                </label>
                <label className="auth-field">
                  <span>Chave de acesso IPTV Flow</span>
                  <input type="text" value={registerLicenseKey} onChange={(event) => setRegisterLicenseKey(event.target.value)} placeholder="Cole sua chave de acesso" autoComplete="off" autoCapitalize="characters" spellCheck={false} maxLength={160} required />
                </label>
                <label className="auth-field">
                  <span>Crie sua senha</span>
                  <input type="password" value={registerPassword} onChange={(event) => setRegisterPassword(event.target.value)} placeholder="Mínimo de 8 caracteres" autoComplete="new-password" maxLength={128} required />
                </label>
                {registerPassword && (
                  <div className={"password-strength strength-" + registerPasswordPolicy.strength} aria-live="polite">
                    <div className="password-strength-top"><span>Força da senha</span><strong>{registerPasswordPolicy.strength === "weak" ? "Fraca" : registerPasswordPolicy.strength === "medium" ? "Média" : "Forte"}</strong></div>
                    <div className="password-strength-track"><i /><i /><i /></div>
                    <div className="password-requirements">
                      <span className={registerPasswordPolicy.checks.length ? "met" : ""}><Check size={12} /> 8 caracteres</span>
                      <span className={registerPasswordPolicy.checks.uppercase ? "met" : ""}><Check size={12} /> Maiúscula</span>
                      <span className={registerPasswordPolicy.checks.number ? "met" : ""}><Check size={12} /> Número</span>
                      <span className={registerPasswordPolicy.checks.symbol ? "met" : ""}><Check size={12} /> Símbolo</span>
                    </div>
                  </div>
                )}
                <label className="auth-field">
                  <span>Confirme sua senha</span>
                  <input type="password" value={registerPasswordConfirm} onChange={(event) => setRegisterPasswordConfirm(event.target.value)} placeholder="Digite a senha novamente" autoComplete="new-password" maxLength={128} required />
                </label>
                {registerPasswordConfirm && <div className={"password-match " + (registerPassword === registerPasswordConfirm ? "matched" : "unmatched")}>{registerPassword === registerPasswordConfirm ? "As senhas coincidem." : "As senhas ainda não coincidem."}</div>}
                {loginError && <div className="auth-error" role="alert"><X size={15} /> {loginError}</div>}
                <button className="auth-submit" type="submit" disabled={loginSubmitting || !registerUsername.trim() || !registerLicenseKey.trim() || !registerPasswordPolicy.valid || registerPassword !== registerPasswordConfirm}>
                  {loginSubmitting ? <LoaderCircle className="spin" size={17} /> : <span>Ativar minha conta <ArrowRight size={16} /></span>}
                </button>
                <button className="auth-mode-switch" type="button" onClick={() => { setAuthMode("login"); setLoginError(""); }}>
                  Já tem uma conta? <strong>Entrar</strong>
                </button>
                <div className="auth-security-note"><ShieldCheck size={15} /><span>Sua senha é protegida no servidor e armazenada com hash seguro.</span></div>
              </form>
            )}
            {savedAccounts.length > 0 && (
              <section className="saved-accounts-card">
                <div className="saved-accounts-heading">
                  <div><strong>Contas salvas neste dispositivo</strong><small>Continue sem digitar a senha novamente.</small></div>
                  <span>{savedAccounts.length}/8</span>
                </div>
                <div className="saved-accounts-list">
                  {savedAccounts.map((account) => (
                    <div className="saved-account-row" key={account.username}>
                      <button type="button" className="saved-account-select" disabled={Boolean(accountActionUsername)} onClick={() => void handleSwitchAccount(account.username)}>
                        <ProfileAvatar profile={readAdminProfile(account.username, account.role === "user" ? "user" : "admin")} className="saved-account-avatar" />
                        <span className="saved-account-copy"><strong>@{account.username}</strong><small>{account.role === "owner" ? "Proprietário" : account.role === "admin" ? "Administrador" : "Cliente"}</small></span>
                        <span className="saved-account-open">{accountActionUsername === account.username ? <LoaderCircle className="spin" size={15} /> : <ArrowRight size={15} />}</span>
                      </button>
                      <button type="button" className="saved-account-remove" aria-label={"Remover @" + account.username} title="Remover conta salva" disabled={Boolean(accountActionUsername)} onClick={() => void handleRemoveSavedAccount(account.username)}><X size={14} /></button>
                    </div>
                  ))}
                </div>
              </section>
            )}
            <div className="auth-card-bottom"><LockKeyhole size={12} /> CHAVE INTERNA · PERMISSÕES POR PERFIL</div>
          </section>
        </div>
      </div>
    );
  }

  return (
    <div
      className="app-shell cyber-shell"
      data-page={page}
      data-worker-state={workerHealth}
      data-theme={profileDraft.themeId || "cyber"}
      data-motion={profileDraft.motionEnabled === false ? "off" : "on"}
      style={{ "--theme-custom-accent": profileDraft.customAccent || "#8b6bfa" } as CSSProperties}
    >
      {pageTransitioning && (
        <div className="flow-transition-overlay" aria-hidden="true">
          <div className="flow-transition-aura" />
          <div className="flow-transition-orbit flow-transition-orbit-one" />
          <div className="flow-transition-orbit flow-transition-orbit-two" />
          <div className="flow-transition-logo"><FlowMark size={58} /></div>
          <div className="flow-transition-wordmark">IPTV<span>FLOW</span></div>
          <div className="flow-transition-caption">CARREGANDO EXPERIÊNCIA</div>
          <div className="flow-transition-progress"><i /></div>
        </div>
      )}
      <aside className={"sidebar " + (mobileMenuOpen ? "sidebar-open" : "")}>
        <div className="brand-lockup">
          <div className="brand-mark"><FlowMark size={31} /></div>
          <div>
            <strong>IPTV<span>Flow</span></strong>
            <small>SMART TEST EXPERIENCE</small>
          </div>
          <button className="mobile-close icon-button" onClick={() => setMobileMenuOpen(false)} aria-label="Fechar menu"><X size={19} /></button>
        </div>

        <div className="workspace-switcher">
          <div className="workspace-avatar">IF</div>
          <div className="workspace-copy"><strong>Meu workspace</strong><small>Plano local</small></div>
          <ChevronDown size={15} />
        </div>

        <div className="nav-caption">MENU PRINCIPAL</div>
        <nav className="side-nav">
          {navigation.map((item) => {
            const Icon = item.icon;
            return (
              <button key={item.id} className={"nav-item " + (page === item.id ? "active" : "")} onClick={() => navigate(item.id)}>
                <Icon size={18} strokeWidth={1.9} />
                <span>{item.label}</span>
                {item.id === "new" && <span className="nav-plus"><Plus size={13} /></span>}
              </button>
            );
          })}
        </nav>

        <div className="sidebar-bottom">
          <div className="help-card">
            <div className="help-icon"><LifeBuoy size={17} /></div>
            <strong>Precisa de ajuda?</strong>
            <p>Consulte o guia de configuração da automação.</p>
            <button onClick={() => setToast("O guia será disponibilizado quando a integração estiver configurada.")}>Acessar guia <ArrowUpRight size={13} /></button>
          </div>
          <button type="button" className="profile-row" onClick={() => navigate("settings")} aria-label="Abrir meu perfil">
            <ProfileAvatar profile={profile} className="profile-avatar" />
            <div className="profile-copy"><strong>{profile.displayName}</strong><small>{profile.title}</small></div>
            <MoreHorizontal size={18} />
          </button>
        </div>
      </aside>

      {mobileMenuOpen && <button className="mobile-backdrop" aria-label="Fechar menu" onClick={() => setMobileMenuOpen(false)} />}

      <main className="main-area">
        <header className="topbar">
          <div className="topbar-left">
            <button className="icon-button mobile-menu-trigger" onClick={() => setMobileMenuOpen(true)} aria-label="Abrir menu"><Menu size={20} /></button>
            <div className={"breadcrumb" + (page === "settings" ? " breadcrumb-settings" : "")}><span>Workspace</span><ChevronRight size={14} /><strong>{navigation.find((item) => item.id === page)?.label}</strong></div>
          </div>
          <div className="topbar-actions">
            <div className={"connection-indicator " + (automationReady ? "connected" : "disconnected")} role="status" aria-live="polite">
              <i />{workerHealth === "checking" ? "Verificando worker" : workerHealth === "offline" ? "Worker offline" : automationReady ? "Automação ativa" : "Automação pausada"}
            </div>
            <button className="icon-button notification-button" onClick={() => setToast("Você está em dia. Nenhuma notificação nova.")} aria-label="Notificações">
              <Bell size={18} /><i />
            </button>
            <button className="icon-button auth-logout-button" onClick={() => void handleLogout()} aria-label="Sair da conta" title="Sair">
              <LogOut size={17} />
            </button>
            <div className="account-switcher">
              <button
                type="button"
                className="topbar-account-trigger"
                onClick={() => {
                  setAccountSwitcherOpen((open) => !open);
                  void loadSavedAccounts(true);
                }}
                aria-expanded={accountSwitcherOpen}
                aria-label="Trocar ou adicionar conta"
              >
                <ProfileAvatar profile={profile} className="topbar-avatar" />
                <span className="topbar-account-copy"><small>Conta ativa</small><strong>@{adminUsername}</strong></span>
                <ChevronDown size={14} />
              </button>
              {accountSwitcherOpen && (
                <div className="account-switcher-menu">
                  <div className="account-switcher-menu-heading"><strong>Suas contas</strong><small>{savedAccounts.length} de 8 salvas neste dispositivo</small></div>
                  <div className="account-switcher-list">
                    {savedAccounts.map((account) => (
                      <div className={"account-switcher-row" + (account.isActive ? " is-current" : "")} key={account.username}>
                        <button type="button" className="account-switcher-select" disabled={Boolean(accountActionUsername) || account.isActive} onClick={() => void handleSwitchAccount(account.username)}>
                          <ProfileAvatar profile={readAdminProfile(account.username, account.role === "user" ? "user" : "admin")} className="account-switcher-avatar" />
                          <span className="account-switcher-user"><strong>@{account.username}</strong><small>{account.role === "owner" ? "Proprietário" : account.role === "admin" ? "Administrador" : "Cliente"}</small></span>
                          {account.isActive ? <span className="account-current-pill">Ativa</span> : accountActionUsername === account.username ? <LoaderCircle className="spin" size={15} /> : <ArrowRight size={14} />}
                        </button>
                        <button type="button" className="account-switcher-remove" aria-label={"Remover @" + account.username} title="Remover conta deste dispositivo" disabled={Boolean(accountActionUsername)} onClick={() => void handleRemoveSavedAccount(account.username)}><X size={13} /></button>
                      </div>
                    ))}
                  </div>
                  <button type="button" className="account-switcher-add" disabled={savedAccounts.length >= 8} onClick={() => {
                    setAccountSwitcherOpen(false);
                    setAccountError("");
                    setAccountUsername("");
                    setAccountPassword("");
                    setAccountRemember(true);
                    setAccountModalOpen(true);
                  }}><Plus size={15} /> Adicionar outra conta</button>
                  {savedAccounts.length >= 8 && <small className="account-switcher-limit">Limite de 8 contas. Remova uma para adicionar outra.</small>}
                  <button type="button" className="account-switcher-settings" onClick={() => { setAccountSwitcherOpen(false); navigate("settings"); }}><Settings2 size={14} /> Perfil e configurações</button>
                </div>
              )}
            </div>
          </div>
        </header>

        <div className="page-content">
          {page === "overview" && (
            <section className="page-section">
              <div className="page-heading">
                <div><div className="eyebrow"><Sparkles size={13} /> CENTRAL DE OPERAÇÕES</div><h1>Visão geral</h1><p>Gere, acompanhe e organize seus testes em uma experiência simples.</p></div>
                <button className="primary-button" onClick={() => navigate("new")}><Plus size={17} /> Novo teste</button>
              </div>

              <div className="hero-panel">
                <div className="hero-copy">
                  <div className="hero-tag"><span /> PAINEL DE CONTROLE</div>
                  <h2>Seu teste IPTV,<br /><em>sem complicação.</em></h2>
                  <p>Informe os dados uma única vez. O IPTV Flow utiliza o sistema FUTEX em segundo plano e organiza o resultado para você.</p>
                  <button className="hero-button" onClick={() => navigate("new")}>Gerar meu teste <ArrowRight size={16} /></button>
                </div>
                <div className="hero-visual" aria-hidden="true">
                  <div className="hero-orbit orbit-one" /><div className="hero-orbit orbit-two" />
                  <div className="hero-core"><FlowMark size={54} /></div>
                  <div className="floating-chip chip-top"><Activity size={14} /> FUTEX em segundo plano</div>
                  <div className="floating-chip chip-bottom"><ShieldCheck size={14} /> Dados prontos para copiar</div>
                  <div className="hero-glow" />
                </div>
              </div>

              <div className="section-title-row"><div><h3>Indicadores</h3><p>Resumo dos testes realizados pelo IPTV Flow</p></div><span className="period-label"><Clock3 size={13} /> Desde o início</span></div>
              <div className="stats-grid">
                <article className="stat-card"><div className="stat-top"><span className="stat-icon violet"><FileClock size={18} /></span><span className="stat-trend neutral">Total</span></div><strong>{stats.total}</strong><p>Solicitações registradas</p><div className="stat-foot"><span className="stat-line violet-line" /><small>Todos os registros locais</small></div></article>
                <article className="stat-card"><div className="stat-top"><span className="stat-icon amber"><Clock3 size={18} /></span><span className="stat-trend neutral">Fila</span></div><strong>{stats.queued}</strong><p>Aguardando processamento</p><div className="stat-foot"><span className="stat-line amber-line" /><small>Inclui rascunhos locais</small></div></article>
                <article className="stat-card"><div className="stat-top"><span className="stat-icon green"><CheckCircle2 size={18} /></span><span className="stat-trend positive">Real</span></div><strong>{stats.completed}</strong><p>Testes concluídos</p><div className="stat-foot"><span className="stat-line green-line" /><small>Confirmados pelo backend</small></div></article>
                <article className="stat-card"><div className="stat-top"><span className="stat-icon red"><Activity size={18} /></span><span className="stat-trend neutral">Atenção</span></div><strong>{stats.failed}</strong><p>Solicitações com falha</p><div className="stat-foot"><span className="stat-line red-line" /><small>Requerem análise</small></div></article>
              </div>

              <div className="dashboard-grid">
                <section className="panel recent-panel">
                  <div className="panel-heading"><div><h3>Atividade recente</h3><p>Seus testes mais recentes</p></div><button className="text-button" onClick={() => navigate("history")}>Ver histórico <ArrowRight size={14} /></button></div>
                  {requests.length === 0 ? (
                    <div className="empty-state"><div className="empty-icon"><FileClock size={22} /></div><strong>Nenhuma atividade por aqui</strong><p>Quando você criar uma solicitação, ela aparecerá nesta lista.</p><button className="secondary-button" onClick={() => navigate("new")}><Plus size={15} /> Criar primeira solicitação</button></div>
                  ) : (
                    <div className="recent-list">
                      {requests.slice(0, 5).map((request) => <button className="recent-row" key={request.id} onClick={() => { setSelectedRequest(request); setPage("history"); }}>
                        <span className="recent-device">{request.device === "Smart TV" ? <Tv size={17} /> : <Monitor size={17} />}</span>
                        <span className="recent-main"><strong>{request.customerName || request.device}</strong><small>{request.brand ? `${request.device} · ${request.brand}` : request.device}</small></span>
                        <span className="recent-date">{formatDate(request.createdAt)}</span>
                        <StatusPill status={request.status} />
                        <ChevronRight className="recent-chevron" size={15} />
                      </button>)}
                    </div>
                  )}
                </section>

                <section className="panel automation-panel">
                  <div className="panel-heading"><div><h3>Serviço de automação</h3><p>Estado da conexão com o processador</p></div><span className="panel-menu"><MoreHorizontal size={18} /></span></div>
                  <div className="service-status">
                    <div className={"service-pulse " + (workerHealth === "online" ? "is-on" : "")}><RadioTower size={21} /></div>
                    <div><strong>{workerHealth === "checking" ? "Verificando conexão" : workerHealth === "offline" ? "Worker indisponível" : automationReady ? "Automação ativa" : "Worker conectado, automação pausada"}</strong><small>{workerHealth === "online" ? "Servidor de automação respondeu ao health check" : "Verifique a URL do worker e as variáveis do servidor"}</small></div>
                  </div>
                  <div className="service-divider" />
                  <div className="service-detail"><span><i className="detail-dot green-dot" /> Interface web</span><strong>Operacional</strong></div>
                  <div className="service-detail"><span><i className={"detail-dot " + (workerHealth === "online" ? "green-dot" : "amber-dot")} /> API de solicitações</span><strong>{workerHealth === "online" ? "Online" : "Offline"}</strong></div>
                  <div className="service-detail"><span><i className={"detail-dot " + (automationReady ? "green-dot" : "amber-dot")} /> Worker FUTEX</span><strong>{automationReady ? "Ativo" : workerHealth === "online" ? "Pausado" : "Indisponível"}</strong></div>
                  <div className="service-note"><LockKeyhole size={14} /><span>Credenciais e dados sensíveis devem ficar somente no servidor.</span></div>
                </section>
              </div>
              <div className="footer-note"><ShieldCheck size={14} /> {automationReady ? "Worker conectado. Solicitações serão processadas pelo atendimento FUTEX." : "A automação só aceitará solicitações quando o worker estiver online e habilitado."}</div>
            </section>
          )}

          {page === "new" && (
            <section className="page-section">
              <div className="page-heading">
                <div><div className="eyebrow"><Zap size={13} /> NOVO TESTE</div><h1>Gerar teste</h1><p>Escolha a geração automática ou registre um teste recebido no site oficial.</p></div>
                <button className="back-button" onClick={() => navigate("overview")}>Voltar ao painel</button>
              </div>
              <div className="new-test-layout">
                {flowStage === "form" ? (
                  <section className="panel request-form flow-form-panel">
                    <form onSubmit={submitRequest} autoComplete={generationMode === "assisted" ? "off" : undefined}>
                      <div className="generation-mode" role="group" aria-label="Modo de atendimento">
                        <button type="button" aria-pressed={generationMode === "automatic"} disabled={submitting || readingClipboard} className={generationMode === "automatic" ? "selected" : ""} onClick={() => setGenerationMode("automatic")}><Zap size={19}/><span><strong>Automático</strong><small>Atendimento pelo servidor</small></span></button>
                        <button type="button" aria-pressed={generationMode === "assisted"} disabled={submitting || readingClipboard} className={generationMode === "assisted" ? "selected" : ""} onClick={() => setGenerationMode("assisted")}><UserRound size={19}/><span><strong>Assistido</strong><small>Teste no site oficial</small></span></button>
                      </div>
                      {generationMode === "assisted" && <div className="assisted-callout">
                        <div><strong>Gere seu teste direto na FUTEX</strong><p>Abra o site em outra aba e copie os dados de um novo atendimento autorizado. A FUTEX pode manter a conversa anterior; confira se o teste corresponde ao cliente antes de salvar.</p></div>
                        <a className="secondary-button" href={FUTEX_OFFICIAL_URL} target="_blank" rel="noopener noreferrer" referrerPolicy="no-referrer"><ArrowUpRight size={16}/> Abrir FUTEX</a>
                      </div>}
                      <div className="form-section-heading"><span className="step-number">01</span><div><h3>Seus dados</h3><p>Precisamos dessas informações para solicitar seu teste.</p></div></div>
                      <div className="form-grid two-columns">
                        <label className="field"><span>Nome completo</span><input disabled={submitting || readingClipboard} value={form.customerName} onChange={(event) => updateForm("customerName", event.target.value)} placeholder="Como podemos te chamar?" autoComplete="name" maxLength={100} required /></label>
                        <label className="field"><span>WhatsApp com DDD</span><input disabled={submitting || readingClipboard} type="tel" inputMode="tel" value={form.contact} onChange={(event) => updateForm("contact", event.target.value)} placeholder="(11) 99999-9999" autoComplete="tel" maxLength={16} required /></label>
                      </div>
                      <div className="form-separator" />
                      <div className="form-section-heading"><span className="step-number">02</span><div><h3>Onde você vai assistir?</h3><p>Escolha o aparelho. A FUTEX indicará o aplicativo compatível durante o atendimento.</p></div></div>
                      <div className="device-grid flow-device-grid">
                        {DEVICE_OPTIONS.map((option) => {
                          const Icon = option.icon;
                          return <button type="button" disabled={submitting || readingClipboard} key={option.value} className={"device-option " + (form.device === option.value ? "selected" : "")} onClick={() => updateForm("device", option.value)} aria-pressed={form.device === option.value}>
                            <span className="device-icon"><Icon size={18} /></span>
                            <strong>{option.value}</strong>
                            <small>{option.detail}</small>
                            {form.device === option.value && <span className="selected-check"><Check size={11} /></span>}
                          </button>;
                        })}
                      </div>
                      <p className="form-availability-note">XCIPTV, IPTV Smarters, Lista M3U, SS IPTV e Duplecast são players e serão tratados como opções de aplicativo, não como aparelhos.</p>
                      {!DEVICES_WITHOUT_BRAND.has(form.device) && <>
                        <div className="form-separator" />
                        <div className="form-section-heading"><span className="step-number">03</span><div><h3>Marca do aparelho</h3><p>Selecione a marca para receber a indicação correta.</p></div></div>
                        <div className="brand-grid">
                          {BRAND_OPTIONS.map((brand) => <button type="button" disabled={submitting || readingClipboard} key={brand} className={"brand-option " + (form.brand === brand ? "selected" : "")} onClick={() => { updateForm("brand", brand); if (brand !== "Outra") updateForm("brandOther", ""); }} aria-pressed={form.brand === brand}>
                            {brand === "Outra" ? <Plus size={14} /> : <span className="brand-option-dot" />}
                            {brand}
                            {form.brand === brand && <Check size={13} />}
                          </button>)}
                        </div>
                        {form.brand === "Outra" && <label className="field other-brand-field"><span>Digite a marca</span><input disabled={submitting || readingClipboard} value={form.brandOther} onChange={(event) => updateForm("brandOther", event.target.value)} placeholder="Ex.: Hisense, Toshiba..." maxLength={60} required /></label>}
                      </>}
                      {generationMode === "assisted" && <>
                        <div className="form-separator"/>
                        <div className="form-section-heading"><span className="step-number">04</span><div><h3>Dados recebidos da FUTEX</h3><p>Copie a mensagem de acesso na FUTEX e importe todos os dados de uma vez.</p></div></div>
                        <label className="assisted-consent"><input type="checkbox" checked={assistedConfirmed} onChange={(event) => setAssistedConfirmed(event.target.checked)} required disabled={submitting || readingClipboard}/><span>Confirmo que recebi esses dados no atendimento oficial e tenho autorização para registrá-los.</span></label>
                        <div className="assisted-paste">
                          <button className="primary-button" type="button" disabled={submitting || readingClipboard} onClick={() => void pasteAssistedText()}>{readingClipboard ? <LoaderCircle className="spin" size={16}/> : <Copy size={16}/>} Colar e salvar</button>
                          <label className="field"><span>Ou cole a mensagem de acesso aqui</span><textarea value={assistedPaste} onChange={(event) => setAssistedPaste(event.target.value)} disabled={submitting || readingClipboard} rows={4} maxLength={40000} placeholder={"URL: ...\nUsuário: ...\nSenha: ..."} autoComplete="off" autoCapitalize="none" spellCheck={false}/></label>
                          <button className="secondary-button" type="button" disabled={submitting || readingClipboard || !assistedPaste.trim()} onClick={() => void importAssistedText(assistedPaste)}>Importar e salvar</button>
                        </div>
                        <div className="assisted-fields">
                          {assistedFields.map((field, index) => <div key={index} className="assisted-field-row">
                            <label className="field"><span>Tipo de dado</span><select disabled={submitting} value={field.label} onChange={(event) => setAssistedFields((current) => current.map((item, i) => i === index ? {...item, label: event.target.value} : item))}>
                              {ASSISTED_FIELDS.map((label) => <option key={label} value={label} disabled={assistedFields.some((item, i) => i !== index && item.label === label)}>{label}</option>)}</select></label>
                            <label className="field"><span>Valor recebido</span><input value={field.value} disabled={submitting} onChange={(event) => setAssistedFields((current) => current.map((item, i) => i === index ? {...item, value: event.target.value} : item))} placeholder="Cole o valor recebido" maxLength={4096} autoComplete="off" autoCapitalize="none" spellCheck={false}/></label>
                            <button type="button" className="secondary-button assisted-remove" disabled={submitting || assistedFields.length === 1} onClick={() => setAssistedFields((current) => current.filter((_, i) => i !== index))} aria-label="Remover campo"><Trash2 size={15}/></button>
                          </div>)}
                          <button className="secondary-button assisted-add" type="button" disabled={submitting || assistedFields.length >= ASSISTED_FIELDS.length} onClick={addAssistedField}><Plus size={15}/> Adicionar outro campo</button>
                        </div>
                        <div className="form-grid two-columns assisted-extra">
                          <label className="field"><span>Aplicativo (opcional)</span><input disabled={submitting || readingClipboard} value={assistedApp} onChange={(event) => setAssistedApp(event.target.value)} maxLength={80} placeholder="Ex.: Uniplay"/></label>
                          <label className="field"><span>Duração informada (opcional)</span><input disabled={submitting || readingClipboard} value={assistedDuration} onChange={(event) => setAssistedDuration(event.target.value)} maxLength={40} placeholder="Ex.: 6 horas"/></label>
                        </div>
                        {assistedError && <p role="alert" className="detail-message assisted-error">{assistedError}</p>}
                      </>}
                      <div className="form-submit-footer">
                        <div className="form-trust-note"><ShieldCheck size={16} /><span><strong>Seus dados protegidos</strong><small>{generationMode === "assisted" ? "Os dados serão salvos no histórico, sem nova solicitação à FUTEX." : "O teste é solicitado diretamente ao sistema FUTEX."}</small></span></div>
                        <button className="primary-button generate-button" type="submit" disabled={submitting || readingClipboard || (generationMode === "assisted" ? workerHealth !== "online" || !workerAssistedEnabled : !automationReady)}>
                          {submitting ? <LoaderCircle className="spin" size={17} /> : generationMode === "assisted" ? <Check size={17}/> : <Zap size={17} />}
                          {submitting ? (generationMode === "assisted" ? "Salvando..." : "Enviando solicitação...") : generationMode === "assisted" ? "Salvar teste no histórico" : "Gerar teste grátis"}
                          {!submitting && <ArrowRight size={16} />}
                        </button>
                      </div>
                      {generationMode === "automatic" && !automationReady && <p className="form-availability-note">{workerHealth === "checking" ? "Verificando conexão com o serviço..." : workerHealth === "offline" ? "Serviço temporariamente indisponível. Tente novamente mais tarde." : "A geração será liberada quando a integração estiver ativa."}</p>}
                      {generationMode === "assisted" && (!workerAssistedEnabled || workerHealth !== "online") && <p className="form-availability-note">O registro ficará disponível quando o serviço estiver conectado e atualizado.</p>}
                    </form>
                  </section>
                ) : (
                  <section className="panel flow-state-panel">
                    {flowRequest && flowPollError?.id === flowRequest.id && <p className="detail-message" role="alert"><strong>Não foi possível atualizar o atendimento:</strong> {flowPollError.message} A solicitação permanece no histórico.</p>}
                    {flowStage === "install" && flowRequest && (
                      <>
                        <div className="flow-state-heading"><span className="step-number">04</span><div><h3>Aplicativo recomendado</h3><p>Esta é a etapa de instalação mostrada pela FUTEX.</p></div><StatusPill status="awaiting_app" /></div>
                        <div className="app-recommendation-card"><span className="app-recommendation-icon"><Monitor size={24} /></span><div><small>APLICATIVO INDICADO</small><strong>{flowRequest.recommendedApp}</strong><p>Para {flowRequest.device}{flowRequest.brand ? " " + flowRequest.brand : ""}.</p></div></div>
                        <p className="detail-message">Instale o aplicativo recomendado no aparelho. Você não precisa abrir o site FUTEX: continue o atendimento por aqui.</p>
                        {flowRequest.message && <p className="detail-message">{flowRequest.message}</p>}
                        <div className="flow-question"><strong>Conseguiu instalar o {flowRequest.recommendedApp}?</strong><p>Responda aqui no IPTV Flow. A automação continuará no servidor, sem abrir o site FUTEX no seu celular.</p></div>
                        <div className="flow-action-row"><button className="secondary-button" type="button" onClick={() => void confirmAppInstalled(false)} disabled={confirmingApp}>{confirmingApp ? <LoaderCircle className="spin" size={15} /> : <X size={15} />} Não consegui</button><button className="primary-button" type="button" onClick={() => void confirmAppInstalled(true)} disabled={confirmingApp}>{confirmingApp ? <LoaderCircle className="spin" size={15} /> : <Check size={15} />} Sim, consegui</button></div>
                      </>
                    )}
                    {flowStage === "waiting" && flowRequest && (
                      <>
                        <div className="flow-state-heading"><span className="step-number">04</span><div><h3>Solicitação em andamento</h3><p>Os dados foram enviados ao serviço de automação.</p></div><StatusPill status={flowRequest.status} /></div>
                        <div className="waiting-state"><span className="waiting-state-icon">{flowRequest.status === "failed" ? <X size={25} /> : flowRequest.status === "needs_human" || flowPollError?.id === flowRequest.id ? <CircleHelp size={25} /> : <LoaderCircle size={25} className="spin" />}</span><strong>{flowRequest.status === "needs_human" ? "Ação manual necessária" : flowRequest.status === "failed" ? "Não foi possível concluir" : "Aguardando resposta da FUTEX"}</strong><p>{flowRequest.message || "Quando a FUTEX indicar o aplicativo ou retornar os dados do teste, eles aparecerão aqui."}</p>{flowRequest.device === "Computador" && flowRequest.status === "needs_human" && <p className="detail-message">Sem um endereço de portal ou credenciais válidas, ainda não há como entrar no IPTV pelo PC.</p>}</div>
                        {(flowRequest.captchaRequired || (flowRequest.status === "needs_human" && /cloudflare|verifica[cç][aã]o humana/i.test(flowRequest.message || ""))) && <div className="cloudflare-panel">
                          <div className="cloudflare-panel-heading"><ShieldCheck size={18} /><div><strong>Verificação humana do Cloudflare</strong><p>A FUTEX pediu uma confirmação de segurança. Toque no desafio abaixo para validar nesta mesma sessão.</p></div></div>
                          {flowRequest.captchaView?.image
                            ? <img className="cloudflare-browser-view" src={flowRequest.captchaView.image} alt="Tela de verificação da FUTEX. Toque no desafio para continuar." onClick={(event) => void clickCloudflareChallenge(event)} />
                            : <div className="cloudflare-loading">{flowRequest.captchaViewError || <><LoaderCircle size={18} className="spin" /> Preparando a tela de verificação...</>}</div>}
                          <p className="cloudflare-hint">A confirmação será enviada ao navegador que já está conectado à FUTEX. Não feche esta solicitação.</p>
                          <button className="secondary-button" type="button" onClick={() => void refreshFlowRequest(true)} disabled={refreshingFlow}>{refreshingFlow ? <LoaderCircle size={14} className="spin" /> : <RefreshCw size={14} />} Atualizar verificação</button>
                        </div>}
                        {flowRequest.chatOptions && flowRequest.chatOptions.length > 0 && <div className="flow-question"><strong>Escolha uma opção para continuar</strong><p>Estas são as opções que a própria FUTEX apresentou para este aparelho.</p><div className="choice-chips">{flowRequest.chatOptions.map((option) => <button type="button" className="choice-chip" key={option} disabled={Boolean(selectingFutexOption) || flowRequest.status === "running"} onClick={() => void chooseFutexOption(option)}>{selectingFutexOption === option ? <LoaderCircle size={13} className="spin" /> : null}{option}</button>)}</div></div>}
                        {flowRequest.status === "failed" && <div className="assisted-callout"><div><strong>Continue pelo modo assistido</strong><p>Se o atendimento oficial estiver disponível no seu navegador, você pode registrar os dados recebidos aqui.</p></div><button type="button" className="primary-button" onClick={() => startAssistedMode(flowRequest)}><UserRound size={16}/> Usar modo assistido</button></div>}
                        <div className="flow-wait-actions"><button className="secondary-button" type="button" onClick={() => void refreshFlowRequest()} disabled={refreshingFlow}>{refreshingFlow ? <LoaderCircle className="spin" size={15} /> : <RefreshCw size={15} />} Atualizar status</button><button className="back-button" type="button" onClick={() => { setFlowStage("form"); setFlowRequest(null); }}>Voltar ao formulário</button></div>
                      </>
                    )}
                    {flowStage === "result" && flowRequest && (
                      <>
                        <div className="flow-state-heading"><span className="step-number">05</span><div><h3>{flowRequest.resultTitle || "Teste gerado com sucesso"}</h3><p>{flowRequest.source === "assisted" ? "Confira os dados que você registrou." : "Confira os dados retornados pela FUTEX para este dispositivo."}</p></div><StatusPill status="completed" /></div>
                        <div className="success-duration"><CheckCircle2 size={19} /><div><strong>{flowRequest.source === "assisted" ? "Registro salvo" : "Teste ativo"}</strong><span>{flowRequest.source === "assisted" ? (flowRequest.duration ? "Duração informada: " + flowRequest.duration : "Validade não verificada pelo IPTV Flow") : (flowRequest.duration || "6 horas") + " de duração"}</span></div></div>
                        {flowRequest.recommendedApp && <div className="result-app-label">Aplicativo: <strong>{flowRequest.recommendedApp}</strong></div>}
                        <div className="credential-grid">
                          {getAccessDetails(flowRequest).map((detail, index) => <div className="credential-card" key={detail.label + "-" + index}><span>{detail.label}</span><strong>{detail.value}</strong><button type="button" onClick={() => void copyValue(detail.label, detail.value)}><Copy size={13} /> Copiar</button></div>)}
                        </div>
                        {getAccessDetails(flowRequest).length > 0 && <button className="primary-button copy-all-button" type="button" onClick={() => void copyResult(flowRequest)}><Copy size={15} /> Copiar todos os dados</button>}
                        {flowRequest.device === "Computador" && flowRequest.source !== "assisted" && <PcAccessGuide request={flowRequest} />}
                        <div className="result-note"><Clock3 size={16} /><p>{flowRequest.source === "assisted" ? "Os dados informados foram salvos. Confira o acesso e a validade diretamente com a FUTEX." : "Seu teste foi gerado pelo sistema FUTEX. Copie as credenciais e informe no aplicativo indicado. Tudo fica organizado no histórico do IPTV Flow."}</p></div>
                        <div className="flow-action-row">
                          <button className="secondary-button" type="button" disabled={submitting} onClick={() => { resetTestDraft(); setPage("history"); }}><History size={16}/> Abrir histórico</button>
                          <button className="primary-button" type="button" disabled={submitting} onClick={startNewTest}><Plus size={16}/> {generationMode === "assisted" ? "Novo teste assistido" : "Novo teste"}</button>
                        </div>
                      </>
                    )}
                  </section>
                )}

                <aside className="new-test-aside">
                  {generationMode === "assisted" ? <div className="panel summary-card"><div className="summary-top"><span className="summary-icon"><UserRound size={17}/></span><span>MODO ASSISTIDO</span></div><h3>Atendimento no site oficial</h3><div className="summary-items"><div><span>Etapa 01</span><strong>Abra a FUTEX</strong></div><div><span>Etapa 02</span><strong>Receba os dados</strong></div><div><span>Etapa 03</span><strong>Registre no histórico</strong></div></div><div className="summary-foot"><ShieldCheck size={15}/><span>O IPTV Flow não gera nem valida o acesso no modo assistido.</span></div></div> : <>
                  <div className="panel summary-card"><div className="summary-top"><span className="summary-icon"><Sparkles size={17} /></span><span>RESUMO</span></div><h3>Teste grátis de 6 horas</h3><p>Uma experiência simples, com a tecnologia original da FUTEX trabalhando em segundo plano.</p><div className="summary-items"><div><span>Etapa 01</span><strong>Seus dados</strong></div><div><span>Etapa 02</span><strong>Processamento FUTEX</strong></div><div><span>Etapa 03</span><strong>Credenciais na tela</strong></div></div><div className="summary-foot"><ShieldCheck size={15} /><span>Você não precisa abrir o site da FUTEX. O resultado aparece aqui no IPTV Flow.</span></div></div>
                  <div className="info-card"><div className="info-card-icon"><CircleHelp size={18} /></div><div><strong>Como funciona</strong><p>Você preenche o formulário do IPTV Flow. Nosso serviço envia os dados ao atendimento original da FUTEX, acompanha a geração e traz as credenciais para esta tela.</p></div></div>
                  </>}
                </aside>
              </div>
            </section>
          )}

          {page === "history" && (
            <section className="page-section">
              <div className="page-heading">
                <div><div className="eyebrow"><History size={13} /> REGISTROS</div><h1>Histórico</h1><p>Consulte e acompanhe as solicitações registradas.</p></div>
                <button className="primary-button" onClick={() => navigate("new")}><Plus size={17} /> Novo teste</button>
              </div>
              <section className="panel history-panel">
                <div className="history-toolbar"><div className="search-box"><Search size={17} /><input value={searchTerm} onChange={(event) => setSearchTerm(event.target.value)} placeholder="Buscar por cliente, aparelho ou marca..." /></div><button className="filter-button" onClick={() => void refreshHistory()}><RefreshCw size={15} /> Atualizar</button></div>
                {filteredRequests.length === 0 ? <div className="empty-state history-empty"><div className="empty-icon"><Search size={22} /></div><strong>{requests.length ? "Nenhum resultado encontrado" : "Seu histórico está vazio"}</strong><p>{requests.length ? "Tente buscar por outro termo." : "As solicitações criadas aparecerão aqui."}</p>{!requests.length && <button className="secondary-button" onClick={() => navigate("new")}><Plus size={15} /> Criar solicitação</button>}</div> : (
                  <div className="table-wrap"><table><thead><tr><th>CLIENTE / ID</th><th>DISPOSITIVO</th><th>CELULAR</th><th>DATA</th><th>STATUS</th><th /></tr></thead><tbody>
                    {filteredRequests.map((request) => [
                       <tr key={request.id} onClick={() => setSelectedRequest((current) => current?.id === request.id ? null : request)} className={`clickable-row ${selectedRequest?.id === request.id ? "selected-row" : ""}`}><td><strong>{request.customerName || "Sem identificação"}</strong><small>{request.source === "assisted" ? "Assistido · " : ""}{request.id.slice(0, 13)}</small></td><td>{request.brand ? `${request.brand} · ${request.device}` : request.device}</td><td>{request.contact}</td><td>{formatDate(request.createdAt)}</td><td><StatusPill status={request.status} /></td><td><button type="button" className="row-more" aria-label="Abrir detalhes da solicitação" onClick={(event) => { event.stopPropagation(); setSelectedRequest((current) => current?.id === request.id ? null : request); }}><ChevronRight size={16} /></button></td></tr>,
                       selectedRequest?.id === request.id ? <tr key={`${request.id}-details`} className="history-expanded-row"><td colSpan={6}><section className="panel detail-panel history-inline-details"><div className="panel-heading"><div><h3>Detalhes da solicitação</h3><p>{request.id}</p></div><button type="button" className="secondary-button" onClick={() => setSelectedRequest(null)}>Fechar</button></div><div className="detail-grid"><div><span>Cliente</span><strong>{request.customerName || "Não informado"}</strong></div><div><span>Contato</span><strong>{request.contact || "Não informado"}</strong></div><div><span>Dispositivo</span><strong>{request.device}</strong></div>{request.brand && <div><span>Marca</span><strong>{request.brand}</strong></div>}<div><span>Status</span><StatusPill status={request.status} /></div></div>{request.message && <p className="detail-message">{request.message}</p>}{(hasTestResult(request) || request.recommendedApp) && <div className="result-box"><div><strong>{request.resultTitle || "Dados retornados pelo serviço"}</strong><button type="button" className="text-button" onClick={() => void copyResult(request)}><Copy size={14} /> Copiar</button></div>{request.recommendedApp && <p>Aplicativo: <b>{request.recommendedApp}</b></p>}{getAccessDetails(request).map((detail, index) => <p key={detail.label + "-" + index}>{detail.label}: <b>{detail.value}</b></p>)}{request.duration && <p>Duração: <b>{request.duration}</b></p>}</div>}{request.status === "needs_human" && /cloudflare|verifica[cç][aã]o humana/i.test(request.message || "") ? <div className="history-captcha-action"><div><strong>Verificação do Cloudflare pendente</strong><p>A tela de confirmação foi preparada. Abra para concluir o atendimento na mesma sessão.</p></div><button className="primary-button" type="button" onClick={() => resumeRequest(request)}><ShieldCheck size={15} /> Abrir verificação</button></div> : (["queued", "running", "awaiting_app"].includes(request.status) && <button className="secondary-button" type="button" onClick={() => resumeRequest(request)}><Activity size={14} /> {request.status === "awaiting_app" ? "Continuar atendimento" : "Acompanhar solicitação"}</button>)}</section></td></tr> : null
                     ])}
                  </tbody></table></div>
                )}
              </section>

            </section>
          )}

          {page === "clients" && userRole === "admin" && (
            <section className="page-section">
              <div className="page-heading">
                <div>
                  <div className="eyebrow"><Users size={13} /> GESTÃO DE ASSINATURAS</div>
                  <h1>Clientes</h1>
                  <p>Gerencie os planos, acompanhe os vencimentos e renove os acessos.</p>
                </div>
                <button className="secondary-button" type="button" onClick={() => void loadClients()}><RefreshCw size={14} /> Atualizar</button>
              </div>

              <div className="clients-summary-grid">
                <article className="panel clients-summary-card">
                  <span className="clients-summary-icon"><Users size={17} /></span>
                  <small>Total de clientes</small>
                  <strong>{clients.length}</strong>
                </article>
                <article className="panel clients-summary-card">
                  <span className="clients-summary-icon summary-active"><CheckCircle2 size={17} /></span>
                  <small>Planos ativos</small>
                  <strong>{clients.filter((item) => item.status === "active" && item.planStatus === "active").length}</strong>
                </article>
                <article className="panel clients-summary-card">
                  <span className="clients-summary-icon summary-expired"><Clock3 size={17} /></span>
                  <small>Planos vencidos</small>
                  <strong>{clients.filter((item) => item.planStatus === "expired").length}</strong>
                </article>
                <article className="panel clients-summary-card">
                  <span className="clients-summary-icon summary-lifetime"><ShieldCheck size={17} /></span>
                  <small>Vitalícios</small>
                  <strong>{clients.filter((item) => item.planCode === "lifetime").length}</strong>
                </article>
              </div>

              <section className="panel clients-panel">
                <div className="panel-heading">
                  <div><h3>Base de clientes</h3><p>O plano começa a contar a partir da ativação da chave. Alterar o plano inicia um novo período a partir de agora.</p></div>
                  <span className="access-panel-icon"><Users size={18} /></span>
                </div>
                {clientsLoading ? (
                  <div className="access-empty"><LoaderCircle className="spin" size={18} /> Carregando clientes...</div>
                ) : clients.length === 0 ? (
                  <div className="access-empty"><Users size={22} /><strong>Nenhum cliente cadastrado</strong><span>Gere uma chave na aba Chaves de acesso para começar.</span></div>
                ) : (
                  <div className="client-list">
                    {clients.map((item) => (
                      <article className="client-row" key={item.username}>
                        <div className="client-identity">
                          <ProfileAvatar
                            profile={{
                              ...DEFAULT_ADMIN_PROFILE,
                              displayName: item.username,
                              title: item.role === "admin" ? "Administrador" : "Usuário",
                              accent: item.avatarAccent || DEFAULT_ADMIN_PROFILE.accent,
                              avatarDataUrl: item.avatarDataUrl || "",
                            }}
                            className="access-user-avatar"
                          />
                          <div className="client-identity-copy">
                            <strong>@{item.username}</strong>
                            <small>Cadastro em {new Date(item.createdAt).toLocaleDateString("pt-BR")}</small>
                            <small>{item.lastLoginAt ? "Último acesso " + new Date(item.lastLoginAt).toLocaleDateString("pt-BR") : "Ainda não entrou"}</small>
                          </div>
                        </div>
                        <div className="client-current-plan">
                          <span>PLANO ATUAL</span>
                          <strong>{clientPlanLabel(item.planCode)}</strong>
                          <span className={"client-plan-status " + (item.planStatus === "expired" ? "is-expired" : "is-active")}>
                            {item.planStatus === "expired" ? "Vencido" : "Ativo"}
                          </span>
                        </div>
                        <div className="client-expiry">
                          <span>VENCIMENTO</span>
                          <strong>{item.planExpiresAt ? new Date(item.planExpiresAt).toLocaleString("pt-BR", { dateStyle: "short", timeStyle: "short" }) : "Sem vencimento"}</strong>
                        </div>
                        <div className="client-plan-editor">
                          <label className="profile-field">
                            <span>Alterar plano</span>
                            <select
                              value={clientPlanDrafts[item.username] || item.planCode}
                              onChange={(event) => setClientPlanDrafts((current) => ({ ...current, [item.username]: event.target.value as ClientPlanCode }))}
                            >
                              {CLIENT_PLANS.map((plan) => <option key={plan.code} value={plan.code}>{plan.label}</option>)}
                            </select>
                          </label>
                          <button className="primary-button" type="button" disabled={clientActionLoading === item.username || (clientPlanDrafts[item.username] || item.planCode) === item.planCode} onClick={() => void updateClientPlan(item.username)}>
                            {clientActionLoading === item.username ? <LoaderCircle className="spin" size={14} /> : <Check size={14} />}
                            {clientActionLoading === item.username ? "Salvando..." : "Aplicar plano"}
                          </button>
                        </div>
                      </article>
                    ))}
                  </div>
                )}
              </section>
            </section>
          )}

          {page === "access" && userRole === "admin" && (
            <section className="page-section">
              <div className="page-heading">
                <div><div className="eyebrow"><KeyRound size={13} /> CONTROLE DE ACESSO</div><h1>Chaves de acesso</h1><p>Gere convites individuais para liberar novas contas no IPTV Flow.</p></div>
                <button className="secondary-button" type="button" onClick={() => { void loadAccessKeys(); if (isOwner) void loadManagedUsers(); }}><RefreshCw size={14} /> Atualizar</button>
              </div>

              <div className="access-layout">
                <section className="panel access-create-panel">
                  <div className="panel-heading"><div><h3>Gerar nova chave</h3><p>Cada chave libera apenas um cadastro.</p></div><span className="access-panel-icon"><KeyRound size={18} /></span></div>
                  <form className="access-create-form" onSubmit={generateAccessKey}>
                    <label className="profile-field"><span>Identificação (opcional)</span><input type="text" value={keyLabel} onChange={(event) => setKeyLabel(event.target.value)} placeholder="Ex.: Cliente João" maxLength={60} /></label>
                    <label className="profile-field"><span>Plano do cliente após ativação</span><select value={keyPlan} onChange={(event) => setKeyPlan(event.target.value as ClientPlanCode)}>{CLIENT_PLANS.map((plan) => <option key={plan.code} value={plan.code}>{plan.label}</option>)}</select></label>
                    <label className="profile-field"><span>Validade da chave para resgate</span><select value={keyExpiry} onChange={(event) => setKeyExpiry(event.target.value)}><option value="1">24 horas</option><option value="7">7 dias</option><option value="30">30 dias</option><option value="90">90 dias</option><option value="365">1 ano</option><option value="never">Sem expiração</option></select></label>
                    <button className="primary-button" type="submit" disabled={keySubmitting}>{keySubmitting ? <LoaderCircle className="spin" size={15} /> : <Plus size={15} />} {keySubmitting ? "Gerando..." : "Gerar chave de acesso"}</button>
                  </form>
                  {generatedKey && <div className="generated-key-box"><div><strong>Chave criada com sucesso</strong><small>Copie agora. Por segurança, o código completo não aparecerá novamente.</small></div><code>{generatedKey}</code><button className="secondary-button" type="button" onClick={() => void copyGeneratedKey()}><Copy size={14} /> Copiar chave</button></div>}
                </section>

                <section className="panel access-list-panel">
                  <div className="panel-heading"><div><h3>Chaves emitidas</h3><p>{accessKeys.length} registro(s) no sistema</p></div><span className="access-panel-icon"><ShieldCheck size={18} /></span></div>
                  {accessKeysLoading ? <div className="access-empty"><LoaderCircle className="spin" size={18} /> Carregando chaves...</div> : accessKeys.length === 0 ? <div className="access-empty"><KeyRound size={22} /><strong>Nenhuma chave emitida</strong><span>Gere a primeira chave para convidar um usuário.</span></div> : (
                    <div className="access-key-list">
                      {accessKeys.map((item) => (
                        <article className="access-key-row" key={item.id}>
                          <div className="access-key-main"><div><strong>{item.label || "Acesso IPTV Flow"}</strong><code>{item.prefix}••••••••</code></div><span className={"access-status status-" + item.status}>{item.status === "active" ? "Disponível" : item.status === "used" ? "Utilizada" : item.status === "expired" ? "Expirada" : "Revogada"}</span></div>
                          <div className="access-key-meta"><span>Plano: {clientPlanLabel(item.planCode)}</span><span>Criada por @{item.createdBy}</span><span>{item.expiresAt ? "Chave expira em " + new Date(item.expiresAt).toLocaleDateString("pt-BR") : "Chave sem expiração"}</span>{item.redeemedBy && <span>Resgatada por @{item.redeemedBy}</span>}</div>
                          {item.status === "active" && <button className="text-button access-revoke-button" type="button" onClick={() => void revokeAccessKey(item.id)}><Trash2 size={13} /> Revogar chave</button>}
                        </article>
                      ))}
                    </div>
                  )}
                </section>
              </div>

              {isOwner && <section className="panel access-users-panel">
                <div className="panel-heading"><div><h3>Administradores e usuários</h3><p>Somente o proprietário pode conceder ou remover permissões administrativas.</p></div><span className="access-panel-icon"><Users size={18} /></span></div>
                {managedUsersLoading ? <div className="access-empty"><LoaderCircle className="spin" size={18} /> Carregando usuários...</div> : managedUsers.length === 0 ? <div className="access-empty">Ainda não há contas cadastradas com chave.</div> : (
                  <div className="access-user-list">
                    {managedUsers.map((item) => <div className="access-user-row" key={item.username}>
                      <ProfileAvatar
                        profile={{
                          ...DEFAULT_ADMIN_PROFILE,
                          displayName: item.username,
                          title: item.role === "admin" ? "Administrador" : "Usuário",
                          accent: item.avatarAccent || DEFAULT_ADMIN_PROFILE.accent,
                          avatarDataUrl: item.avatarDataUrl || "",
                        }}
                        className="access-user-avatar"
                      />
                      <div className="access-user-main"><strong>@{item.username}</strong><small>Criado em {new Date(item.createdAt).toLocaleDateString("pt-BR")} · {item.lastLoginAt ? "Último acesso " + new Date(item.lastLoginAt).toLocaleDateString("pt-BR") : "Ainda não entrou"}</small></div>
                      <span className={"access-role " + (item.role === "admin" ? "role-admin" : "role-user")}>{item.role === "admin" ? "Administrador" : "Usuário"}</span>
                      <button className="secondary-button" type="button" disabled={userActionLoading === item.username} onClick={() => void changeUserRole(item.username, item.role === "admin" ? "user" : "admin")}>{userActionLoading === item.username ? <LoaderCircle className="spin" size={14} /> : item.role === "admin" ? "Remover admin" : "Tornar admin"}</button>
                    </div>)}
                  </div>
                )}
              </section>}
            </section>
          )}

          {page === "settings" && (
            <section className="page-section">
              <div className="page-heading"><div><div className="eyebrow"><Settings2 size={13} /> PREFERÊNCIAS</div><h1>Configurações</h1><p>Gerencie as conexões e os parâmetros do aplicativo.</p></div></div>
              <div className="settings-layout">
                <section className="panel settings-panel appearance-settings-panel">
                  <div className="settings-heading">
                    <span className="settings-icon"><Palette size={19} /></span>
                    <div><h3>Aparência do aplicativo</h3><p>Escolha um tema, personalize a cor principal e controle os efeitos visuais.</p></div>
                    <span className="appearance-live-pill"><i /> Prévia ao vivo</span>
                  </div>
                  <div className="appearance-section-label">TEMAS DISPONÍVEIS</div>
                  <div className="theme-choice-grid" role="group" aria-label="Selecionar tema do aplicativo">
                    {THEME_OPTIONS.map((theme) => (
                      <button
                        key={theme.id}
                        type="button"
                        className={"theme-choice" + (profileDraft.themeId === theme.id ? " selected" : "")}
                        data-theme-preview={theme.id}
                        aria-pressed={profileDraft.themeId === theme.id}
                        onClick={() => setProfileDraft((current) => ({ ...current, themeId: theme.id }))}
                        disabled={profileSaving}
                      >
                        <span className="theme-preview" aria-hidden="true">
                          <i className="theme-preview-sidebar" />
                          <i className="theme-preview-content" />
                          <i className="theme-preview-accent" />
                        </span>
                        <span className="theme-choice-copy"><strong>{theme.label}</strong><small>{theme.description}</small></span>
                        {profileDraft.themeId === theme.id && <span className="theme-choice-check"><Check size={13} /></span>}
                      </button>
                    ))}
                  </div>
                  <div className="appearance-controls">
                    <label className={"theme-color-control" + (profileDraft.themeId === "custom" ? " is-active" : "")}>
                      <span className="theme-color-copy"><strong>Cor personalizada</strong><small>Use qualquer cor para os destaques.</small></span>
                      <input
                        type="color"
                        value={profileDraft.customAccent || "#8b6bfa"}
                        onChange={(event) => setProfileDraft((current) => ({ ...current, themeId: "custom", customAccent: event.target.value }))}
                        aria-label="Escolher cor personalizada"
                        disabled={profileSaving}
                      />
                    </label>
                    <label className="motion-control">
                      <span className="motion-control-copy"><strong>Animações da interface</strong><small>Transições suaves e elementos em movimento.</small></span>
                      <input
                        type="checkbox"
                        checked={profileDraft.motionEnabled !== false}
                        onChange={(event) => setProfileDraft((current) => ({ ...current, motionEnabled: event.target.checked }))}
                        disabled={profileSaving}
                      />
                      <span className="motion-switch" aria-hidden="true" />
                    </label>
                  </div>
                  <div className="appearance-footer">
                    <p><ShieldCheck size={14} /> Preferências vinculadas à sua conta e sincronizadas entre dispositivos.</p>
                    <button className="primary-button" type="button" onClick={() => void saveAppearance()} disabled={profileSaving}>
                      {profileSaving ? <LoaderCircle className="spin" size={14} /> : <Check size={14} />}
                      {profileSaving ? "Salvando..." : "Salvar aparência"}
                    </button>
                  </div>
                </section>
                <section className="panel settings-panel profile-settings-panel">
                  <div className="profile-editor-header">
                    <div className="profile-editor-identity">
                      <ProfileAvatar profile={profileDraft} className="profile-large-avatar" />
                      <div className="profile-editor-copy">
                        <span className="profile-editor-kicker"><UserRound size={12} /> {userRole === "admin" ? "PERFIL ADMINISTRATIVO" : "MEU PERFIL"}</span>
                        <h3>{profileDraft.displayName || "Seu nome"}</h3>
                        <p>{profileDraft.title || "Cargo ou identificação"} · @{adminUsername}</p>
                      </div>
                    </div>
                    <label className="profile-upload-button">
                      <Camera size={14} /> Alterar foto
                      <input type="file" accept="image/jpeg,image/png,image/webp" onChange={handleAvatarUpload} aria-label="Escolher foto de perfil" />
                    </label>
                  </div>
                  <form className="profile-editor-form" onSubmit={saveProfile}>
                    <div className="profile-form-grid">
                      <label className="profile-field">
                        <span>Nome de exibição</span>
                        <input type="text" value={profileDraft.displayName} onChange={(event) => setProfileDraft((current) => ({ ...current, displayName: event.target.value }))} placeholder="João | Dev" maxLength={40} minLength={2} required />
                      </label>
                      <label className="profile-field">
                        <span>Função / cargo</span>
                        <input type="text" value={profileDraft.title} onChange={(event) => setProfileDraft((current) => ({ ...current, title: event.target.value }))} placeholder="Proprietário" maxLength={40} />
                      </label>
                      <label className="profile-field profile-field-wide">
                        <span>Sobre você</span>
                        <textarea value={profileDraft.bio} onChange={(event) => setProfileDraft((current) => ({ ...current, bio: event.target.value }))} placeholder="Conte um pouco sobre você..." maxLength={140} rows={3} />
                      </label>
                      <div className="profile-field profile-field-wide">
                        <span><Palette size={13} /> Cor de destaque</span>
                        <div className="profile-color-options" role="group" aria-label="Escolher cor do perfil">
                          {PROFILE_ACCENTS.map((accent) => (
                            <button key={accent.value} type="button" className="profile-color-swatch" style={{ backgroundColor: accent.value }} aria-label={accent.label} aria-pressed={profileDraft.accent === accent.value} title={accent.label} onClick={() => setProfileDraft((current) => ({ ...current, accent: accent.value }))}>
                              {profileDraft.accent === accent.value && <Check size={14} />}
                            </button>
                          ))}
                        </div>
                      </div>
                    </div>
                    <div className="profile-meta-row">
                      <div><span>Usuário de acesso</span><strong>{adminUsername}</strong><small>Identificador usado no login. Não é alterado pelo nome de exibição.</small></div>
                      <div><span>Nível de acesso</span><strong>{userRole === "admin" ? (adminUsername === "1joaodev" ? "Proprietário · Administrador" : "Administrador") : "Usuário"}</strong><small>{userRole === "admin" ? "Acesso administrativo autorizado pelo servidor." : "Acesso comum liberado por chave interna do IPTV Flow."}</small></div>
                    </div>
                    <div className="profile-editor-actions">
                      <button className="secondary-button" type="button" onClick={() => setProfileDraft(profile)}>Descartar alterações</button>
                      <button className="secondary-button" type="button" onClick={() => void resetProfile()} disabled={profileSaving}>Restaurar padrão</button>
                      {profileDraft.avatarDataUrl && <button className="secondary-button profile-remove-photo" type="button" onClick={() => setProfileDraft((current) => ({ ...current, avatarDataUrl: "" }))}><Trash2 size={14} /> Remover foto</button>}
                      <button className="primary-button" type="submit" disabled={profileSaving}>{profileSaving ? <LoaderCircle className="spin" size={15} /> : <Check size={15} />} {profileSaving ? "Salvando..." : "Salvar perfil"}</button>
                    </div>
                  </form>
                  <div className="profile-storage-note"><ShieldCheck size={14} /><span>Foto e personalizações sincronizadas com sua conta para aparecerem também aos administradores. Sua senha é gerenciada pelo serviço de autenticação.</span></div>
                </section>

                <section className="panel settings-panel">
                  <div className="settings-heading">
                    <span className="settings-icon"><Bell size={19} /></span>
                    <div><h3>Notificações</h3><p>Receba um aviso quando um teste for concluído ou apresentar erro.</p></div>
                    <span className={"config-value " + (pushEnabled ? "configured" : "pending")}>{pushEnabled ? "Ativas" : pushConfigured ? "Desativadas" : "Configuração pendente"}</span>
                  </div>
                  <div className="settings-row">
                    <div><strong>Notificações neste dispositivo</strong><small>Receba atualizações mesmo quando o IPTV Flow não estiver aberto, se o sistema permitir.</small></div>
                    <button className={pushEnabled ? "secondary-button" : "primary-button"} type="button" onClick={() => void (pushEnabled ? disablePushNotifications() : enablePushNotifications())} disabled={pushBusy || !pushConfigured}>
                      {pushBusy ? <LoaderCircle className="spin" size={14} /> : <Bell size={14} />}
                      {pushBusy ? "Aguarde..." : pushEnabled ? "Desativar" : "Ativar notificações"}
                    </button>
                  </div>
                  {!pushConfigured && <div className="settings-callout"><ShieldCheck size={16} /><p>O aplicativo está preparado. Falta cadastrar VAPID_PUBLIC_KEY, VAPID_PRIVATE_KEY e VAPID_SUBJECT nas variáveis do serviço Worker no Railway.</p></div>}
                  {pushConfigured && !pushEnabled && <p className="profile-storage-note"><Smartphone size={14} /> No iPhone, adicione o IPTV Flow à Tela de Início e abra pelo ícone para ativar notificações.</p>}
                </section>

                <section className="panel settings-panel password-settings-panel">
                  <div className="settings-heading">
                    <span className="settings-icon"><LockKeyhole size={19} /></span>
                    <div><h3>Segurança da conta</h3><p>Altere a senha usada para entrar no IPTV Flow.</p></div>
                  </div>
                  <form className="password-change-form" onSubmit={handleChangePassword}>
                    <label className="profile-field">
                      <span>Senha atual</span>
                      <input type="password" value={passwordCurrent} onChange={(event) => setPasswordCurrent(event.target.value)} placeholder="Digite sua senha atual" autoComplete="current-password" maxLength={128} required />
                    </label>
                    <label className="profile-field">
                      <span>Nova senha</span>
                      <input type="password" value={passwordNew} onChange={(event) => setPasswordNew(event.target.value)} placeholder="Crie uma nova senha" autoComplete="new-password" minLength={8} maxLength={128} required />
                    </label>
                    {passwordNew && (
                      <div className={"password-strength strength-" + changePasswordPolicy.strength} aria-live="polite">
                        <div className="password-strength-top"><span>Força da nova senha</span><strong>{changePasswordPolicy.strength === "weak" ? "Fraca" : changePasswordPolicy.strength === "medium" ? "Média" : "Forte"}</strong></div>
                        <div className="password-strength-track"><i /><i /><i /></div>
                        <div className="password-requirements">
                          <span className={changePasswordPolicy.checks.length ? "met" : ""}><Check size={12} /> 8 caracteres</span>
                          <span className={changePasswordPolicy.checks.uppercase ? "met" : ""}><Check size={12} /> Maiúscula</span>
                          <span className={changePasswordPolicy.checks.number ? "met" : ""}><Check size={12} /> Número</span>
                          <span className={changePasswordPolicy.checks.symbol ? "met" : ""}><Check size={12} /> Símbolo</span>
                        </div>
                      </div>
                    )}
                    <label className="profile-field">
                      <span>Confirmar nova senha</span>
                      <input type="password" value={passwordConfirm} onChange={(event) => setPasswordConfirm(event.target.value)} placeholder="Digite a nova senha novamente" autoComplete="new-password" maxLength={128} required />
                    </label>
                    {passwordConfirm && <div className={"password-match " + (passwordNew === passwordConfirm ? "matched" : "unmatched")}>{passwordNew === passwordConfirm ? "As senhas coincidem." : "As senhas ainda não coincidem."}</div>}
                    <div className="password-change-footer">
                      <span><ShieldCheck size={14} /> A senha é verificada e atualizada com segurança no servidor.</span>
                      <button className="primary-button" type="submit" disabled={passwordSubmitting}>
                        {passwordSubmitting ? <LoaderCircle className="spin" size={15} /> : <Check size={15} />}
                        {passwordSubmitting ? "Atualizando..." : "Alterar senha"}
                      </button>
                    </div>
                  </form>
                </section>

                {userRole === "admin" && <><section className="panel settings-panel"><div className="settings-heading"><span className="settings-icon"><RadioTower size={19} /></span><div><h3>Integração de automação</h3><p>Conexão entre o aplicativo e o serviço que processa as solicitações.</p></div><span className={"config-value " + (automationReady ? "configured" : "pending")}>{workerHealth === "checking" ? "Verificando" : automationReady ? "Ativo" : workerHealth === "online" ? "Pausado" : "Offline"}</span></div><div className="settings-row"><div><strong>Proxy seguro da aplicação</strong><small>A chave do worker permanece no servidor Vercel.</small></div><span className="config-value configured">Configurado</span></div><div className="settings-row"><div><strong>Autenticação administrativa</strong><small>Acesso por sessão segura, sem armazenar senha no navegador.</small></div><span className="config-value configured">Protegida</span></div><div className="settings-row"><div><strong>Worker de automação</strong><small>Processador Playwright executado em servidor persistente.</small></div><span className={"config-value " + (workerHealth === "online" ? "configured" : "pending")}>{workerHealth === "checking" ? "Verificando" : workerHealth === "online" ? "Online" : "Offline"}</span></div><div className="settings-row"><div><strong>Conexão FUTEX</strong><small>O worker usa o atendimento original da FUTEX e devolve os dados ao IPTV Flow.</small></div><span className={"config-value " + (automationReady ? "configured" : "pending")}>{workerAutomationEnabled ? "Ativa" : "Desativada"}</span></div><div className="settings-row"><div><strong>Formulário próprio + FUTEX</strong><small>O usuário preenche o formulário próprio; a FUTEX processa o teste em segundo plano.</small></div><span className="config-value configured">Integração</span></div>
<div className="settings-callout"><LockKeyhole size={16} /><p>A sessão administrativa usa cookie HttpOnly, Secure e SameSite=Strict. A senha é validada exclusivamente no servidor; o token interno do worker nunca é enviado ao navegador.</p></div><button className="secondary-button" type="button" onClick={() => void checkWorkerHealth()}><RefreshCw size={14} /> Verificar conexão</button><button className="secondary-button" type="button" onClick={() => void runFutexDiagnostic()} disabled={diagnosingFutex || workerHealth !== "online"}>{diagnosingFutex ? <LoaderCircle className="spin" size={14} /> : <Activity size={14} />} {diagnosingFutex ? "Analisando site..." : "Diagnosticar FUTEX"}</button>{futexDiagnostic && <><pre className="diagnostic-output">{futexDiagnostic}</pre><button className="text-button" type="button" onClick={() => void copyValue("Diagnóstico", futexDiagnostic)}><Copy size={14} /> Copiar diagnóstico</button></>}</section>
                <section className="panel settings-panel"><div className="settings-heading"><span className="settings-icon"><Gauge size={19} /></span><div><h3>Ambiente do aplicativo</h3><p>Informações de execução desta versão.</p></div></div><div className="settings-row"><div><strong>Interface web</strong><small>Aplicação React responsiva.</small></div><span className="config-value configured">Operacional</span></div><div className="settings-row"><div><strong>Armazenamento local</strong><small>Rascunhos salvos neste navegador.</small></div><span className="config-value configured">Ativo</span></div><div className="settings-row"><div><strong>Sincronização entre dispositivos</strong><small>Histórico persistido no volume do servidor worker.</small></div><span className="config-value configured">Preparada</span></div></section></>}
              </div>
            </section>
          )}
        </div>
      </main>

      <nav className={"mobile-bottom-nav" + (userRole === "admin" ? " mobile-bottom-nav-admin" : "")}>
        {navigation.map((item) => { const Icon = item.icon; return <button key={item.id} className={page === item.id ? "active" : ""} onClick={() => navigate(item.id)}><Icon size={19} /><span>{item.id === "overview" ? "Início" : item.id === "new" ? "Novo" : item.id === "history" ? "Histórico" : item.id === "access" ? "Chaves" : "Ajustes"}</span></button>; })}
      </nav>

      {accountModalOpen && (
        <div
          className="account-modal-backdrop"
          role="presentation"
          onMouseDown={(event) => {
            if (event.target === event.currentTarget && !accountSubmitting) setAccountModalOpen(false);
          }}
        >
          <section className="account-modal" role="dialog" aria-modal="true" aria-labelledby="account-modal-title">
            <button type="button" className="account-modal-close" onClick={() => setAccountModalOpen(false)} disabled={accountSubmitting} aria-label="Fechar"><X size={17} /></button>
            <div className="account-modal-icon"><UserRound size={21} /></div>
            <div className="account-modal-eyebrow">GERENCIAR CONTAS</div>
            <h2 id="account-modal-title">Adicionar outra conta</h2>
            <p>Entre com os dados de uma conta existente. Ela ficará salva neste dispositivo para você alternar quando quiser.</p>
            <form className="account-modal-form" onSubmit={handleAddAccount}>
              <label className="auth-field">
                <span>Nome de usuário</span>
                <input type="text" value={accountUsername} onChange={(event) => setAccountUsername(event.target.value)} placeholder="Digite o usuário" autoComplete="username" autoCapitalize="none" spellCheck={false} maxLength={64} required />
              </label>
              <label className="auth-field">
                <span>Senha de acesso</span>
                <input type="password" value={accountPassword} onChange={(event) => setAccountPassword(event.target.value)} placeholder="Digite a senha" autoComplete="current-password" maxLength={128} required />
              </label>
              <label className="auth-remember-option account-modal-remember">
                <input type="checkbox" checked={accountRemember} onChange={(event) => setAccountRemember(event.target.checked)} />
                <span className="auth-remember-check"><Check size={12} /></span>
                <span className="auth-remember-copy"><strong>Manter esta conta salva por 30 dias</strong><small>A senha não será armazenada. Você poderá remover a conta a qualquer momento.</small></span>
              </label>
              {accountError && <div className="auth-error" role="alert"><X size={15} /> {accountError}</div>}
              <button className="auth-submit account-modal-submit" type="submit" disabled={accountSubmitting || !accountUsername.trim() || !accountPassword}>
                {accountSubmitting ? <LoaderCircle className="spin" size={17} /> : <span>Adicionar e entrar <ArrowRight size={16} /></span>}
              </button>
            </form>
            <div className="account-modal-footnote"><ShieldCheck size={14} /> Até 8 contas salvas. Cada conta mantém sua própria sessão segura.</div>
          </section>
        </div>
      )}

      {toast && <div className="toast-message"><span><Check size={15} /></span>{toast}<button onClick={() => setToast("")} aria-label="Fechar"><X size={15} /></button></div>}
    </div>
  );
}

export default App;
