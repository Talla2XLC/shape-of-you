<script setup lang="ts">
import { createIdentityApi, createAccountApi, IdentityApiError } from "~/lib/identity-api";
import { readIdentityCsrfCookie } from "~/lib/browser-security";
import { confirmAction, registerPasskey } from "~/lib/webauthn";
import type { MessageKey } from "~/lib/ui-text";

const { setupMode } = defineProps<{ setupMode:boolean }>();
const { t } = useLanguage();
const api = setupMode ? createAccountApi() : createIdentityApi();
const status = shallowRef<Awaited<ReturnType<typeof api.recoveryState>>>();
const enabled = computed(() => status.value?.address && (status.value.totp || status.value.remaining > 0));
const stage = ref<"overview"|"address"|"email"|"totp"|"codes"|"factor"|"disable"|"rotate"|"replace"|"done">(setupMode?"overview":"address");
const email = ref("");
const code = ref("");
const backup = ref(false);
const busy = ref(false);
const error = ref<MessageKey>();
const qr = ref<HTMLCanvasElement>();
const manual = ref("");
const codes = ref<string[]>([]);
const heading = ref<HTMLElement>();
let attempt: {id:string;nonce:string} | undefined;
let ticket:string|undefined;
let registration:string|undefined;
let disposed=false;

function reset() {
  manual.value = email.value = code.value = "";
  attempt=ticket=registration=undefined;
  codes.value=[];
  error.value=undefined;
  backup.value=false;
  stage.value=setupMode?"overview":"address";
}

function csrf() {
  const token=readIdentityCsrfCookie(document.cookie);
  if(!token) throw new IdentityApiError(403,"csrf_missing");
  return token;
}
async function run(action:()=>Promise<void>) {
  if(busy.value || disposed) return;
  busy.value=true;
  error.value=undefined;
  try {
    await action();
  } catch(cause) {
    error.value=cause instanceof IdentityApiError && cause.status===429?"rateLimited":
      cause instanceof IdentityApiError && cause.status===503?"recoveryUnavailable":"recoveryFailure";
    code.value="";
  } finally {
    busy.value=false;
  }
}
async function refresh() {
  reset();
  if(setupMode) {
    const state=await api.recoveryState();
    if(typeof state.available!=="boolean") throw new IdentityApiError(503,"unavailable");
    status.value=state;
  }
}
function send() {
  return run(async()=>{
    const token=setupMode?csrf():undefined;
    const proof=token?await confirmAction(api,"email",token):undefined;
    attempt=await api.recovery(setupMode?"security/email":"recovery/email",{address:email.value.trim()},token,proof);
    stage.value="email";
    code.value="";
  });
}
function verify() {
  return run(async()=>{
    if(stage.value==="email" && attempt) {
      const result=await api.recovery<{ticket?:string;verified:boolean}>(setupMode?"security/email/verify":"recovery/email/verify",
        {...attempt,code:code.value},setupMode?csrf():undefined);
      if(!result.verified) throw new Error("Not verified");
      if(setupMode) return refresh();
      if(!result.ticket) throw new Error("No proof");
      ticket=result.ticket;
      stage.value="factor";
    } else if(stage.value==="factor" && ticket && attempt) {
      const result=await api.recovery<{recoveryToken:string}>("recovery/complete",
        {id:attempt.id,ticket,method:backup.value?"backup":"totp",code:code.value});
      if(!result.recoveryToken) throw new Error("No authorization");
      registration=result.recoveryToken;
      ticket=attempt=undefined;
      stage.value="replace";
    } else if(stage.value==="totp") {
      await api.recovery("security/totp/verify",{code:code.value},csrf());
      await refresh();
    }
    code.value="";
  });
}
function setupApp(){
  return run(async()=>{
    const token=csrf();
    const proof=await confirmAction(api,"totp",token);
    const {otpauthUri}=await api.recovery<{otpauthUri:string}>("security/totp/setup",{},token,proof);
    const uri=new URL(otpauthUri);
    if(uri.protocol!=="otpauth:"||!uri.searchParams.get("secret")) throw new Error("Invalid enrollment");
    manual.value=uri.searchParams.get("secret")!;
    stage.value="totp";
    await nextTick();
    const {toCanvas}=await import("qrcode");
    if(qr.value) await toCanvas(qr.value,otpauthUri,{width:224,margin:4});
  });
}
function manage(action:"codes"|"disable"){
  return run(async()=>{
    const token=csrf();
    const proof=await confirmAction(api,action,token);
    const result=await api.recovery<{codes:string[]}>("security/recovery",{action},token,proof);
    if(action==="disable") return refresh();
    codes.value=result.codes;
    stage.value="codes";
  });
}
function replaceKey(){
  return run(async()=>{
    if(!registration) throw new Error("Missing recovery authorization");
    await registerPasskey(api,{bearer:registration});
    reset();
    stage.value="done";
  });
}
watch(stage,async()=>{await nextTick();heading.value?.focus();});
onMounted(()=>{if(setupMode) void run(refresh);});
onBeforeUnmount(()=>{disposed=true;reset();});
</script>

<template>
  <article
    class="panel recovery-panel"
    :aria-busy="busy"
  >
    <h2
      ref="heading"
      tabindex="-1"
    >
      <AppIcon name="shield" /> {{ t('recoveryTitle') }}
    </h2>
    <StatusNotice
      v-if="error"
      kind="error"
      :message="t(error)"
    />
    <fieldset :disabled="busy">
      <template v-if="stage==='overview'">
        <p class="item-meta">
          {{ t('recoveryIntro') }}
        </p>
        <p
          v-if="status?.available"
          class="status-notice"
          :class="{ 'status-success': enabled }"
        >
          {{ t(enabled?'recoveryEnabled':'recoveryMissing') }}
        </p>
        <p v-if="status?.address">
          {{ status.address }} · {{ t('backupCount') }} {{ status.remaining }}
        </p>
        <p v-if="status?.totp">
          {{ t('authApp') }} · {{ t('recoveryActive') }}
        </p>
        <p v-if="status && !status.available">
          {{ t('recoveryUnavailable') }}
        </p>
        <div class="button-row">
          <button
            v-if="status?.available"
            class="button"
            @click="stage='address'"
          >
            {{ t(status.address?'changeRecoveryMail':'recoveryStart') }}
          </button>
          <template v-if="status?.address && status.available">
            <button
              class="button button-secondary"
              @click="setupApp"
            >
              {{ t(status.totp?'recoveryAgain':'authAppSetup') }}
            </button>
            <button
              class="button button-secondary"
              @click="status.remaining ? stage='rotate' : manage('codes')"
            >
              {{ t(status.remaining?'rotateBackup':'generateBackup') }}
            </button>
          </template>
          <button
            v-if="status?.address || status?.totp"
            class="button button-danger"
            @click="stage='disable'"
          >
            {{ t('disableRecovery') }}
          </button>
          <button
            v-if="error"
            class="button button-secondary"
            @click="run(refresh)"
          >
            {{ t('tryAgain') }}
          </button>
        </div>
      </template>
      <template v-else-if="stage==='address'">
        <p v-if="!setupMode">
          {{ t('trySpare') }}
        </p>
        <p class="item-meta">
          {{ t(setupMode?'recoveryAddressHint':'recoveryIntro') }}
        </p>
        <form @submit.prevent="send">
          <label class="field">{{ t('recoveryAddress') }}<input
            v-model="email"
            type="email"
            required
            maxlength="254"
            autocomplete="email"
          ></label>
          <button class="button">
            {{ t('sendMailCode') }}
          </button>
        </form>
        <p
          v-if="!setupMode"
          class="item-meta"
        >
          {{ t('noProof') }}
        </p>
      </template>
      <template v-else-if="stage==='email'||stage==='totp'||stage==='factor'">
        <p v-if="stage==='email'">
          {{ t('mailHelp') }}
        </p>
        <template v-if="stage==='totp'">
          <p>{{ t('qrInstructions') }}</p>
          <canvas
            ref="qr"
            :aria-label="t('authApp')"
          />
          <details><summary>{{ t('manualSetup') }}</summary><code>{{ manual }}</code></details>
        </template>
        <template v-if="stage==='factor'">
          <p>{{ t('enterFactor') }}</p>
          <div class="button-row">
            <button
              class="button"
              :class="{'button-secondary':backup}"
              :aria-pressed="!backup"
              @click="backup=false;code=''"
            >
              {{ t('authApp') }}
            </button>
            <button
              class="button"
              :class="{'button-secondary':!backup}"
              :aria-pressed="backup"
              @click="backup=true;code=''"
            >
              {{ t('backupLabel') }}
            </button>
          </div>
        </template>
        <form @submit.prevent="verify">
          <label class="field">{{ t(stage==='email'?'verifyMailCode':backup?'backupLabel':'authCode') }}
            <input
              v-model.trim="code"
              type="text"
              :inputmode="backup?'text':'numeric'"
              autocomplete="one-time-code"
              :maxlength="backup?32:6"
              :pattern="backup?'[a-fA-F0-9]{32}':'[0-9]{6}'"
              required
              spellcheck="false"
            >
          </label>
          <button class="button">
            {{ t('recoveryCheck') }}
          </button>
        </form>
      </template>
      <template v-else-if="stage==='codes'">
        <p>{{ t('storeBackup') }}</p>
        <code
          v-for="item in codes"
          :key="item"
        >{{ item }}</code>
        <button
          class="button"
          @click="run(refresh)"
        >
          {{ t('backupSaved') }}
        </button>
      </template>
      <template v-else-if="stage==='disable'||stage==='rotate'">
        <p class="privacy-warning">
          {{ t(stage==='disable'?'disableWarning':'rotateWarning') }}
        </p>
        <button
          class="button button-danger"
          @click="manage(stage==='disable'?'disable':'codes')"
        >
          {{ t(stage==='disable'?'disableRecovery':'rotateBackup') }}
        </button>
      </template>
      <template v-else-if="stage==='replace'">
        <p class="privacy-warning">
          {{ t('replaceWarning') }}
        </p>
        <button
          class="button"
          @click="replaceKey"
        >
          {{ t('replacePasskeys') }}
        </button>
      </template>
      <p
        v-else
        role="status"
        class="status-notice status-success"
      >
        {{ t('replaceDone') }}
      </p>
      <button
        v-if="!['overview','codes','done'].includes(stage) && (setupMode||stage!=='address')"
        class="button button-secondary"
        @click="reset"
      >
        {{ t(setupMode?'cancel':'recoveryRetry') }}
      </button>
      <NuxtLink
        v-if="!setupMode"
        class="button button-secondary"
        to="/sign-in"
      >
        {{ t('signInWithAPasskey') }}
      </NuxtLink>
    </fieldset>
    <p
      v-if="busy"
      role="status"
    >
      {{ t('loading') }}
    </p>
  </article>
</template>

<style scoped>
fieldset { border:0; padding:0; margin:0; min-width:0; }
fieldset > * { margin-top:16px; }
fieldset > .button { margin-right:8px; }
h2 { display:flex; align-items:center; gap:10px; }
canvas { display:block; max-width:100%; height:auto!important; border-radius:16px; }
code { display:block; padding:12px; margin:10px 0; background:var(--back); overflow-wrap:anywhere; user-select:all; }
</style>
