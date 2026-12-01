<script setup lang="ts">
import {ref} from 'vue';import {Server,Check} from 'lucide-vue-next';
import {backendOrigin,setBackendOrigin} from '../backend';import {t} from '../i18n';
defineProps<{connected:boolean;checking:boolean}>();
const emit=defineEmits(['configured']);const draft=ref(backendOrigin.value),error=ref('');
function save(){error.value='';try{setBackendOrigin(draft.value);draft.value=backendOrigin.value;emit('configured');}catch{error.value='hosting.invalidUrl';}}
</script>
<template><section class="backend-connection" :aria-label="t('hosting.title')"><div class="hosting-state" role="status"><Check v-if="connected" :size="18"/><Server v-else :size="18"/><strong>{{t(checking?'hosting.checking':connected?'hosting.connected':'hosting.pending')}}</strong></div><p>{{t('hosting.hint')}}</p><label class="field"><span>{{t('hosting.apiLabel')}}</span><input v-model="draft" type="url" placeholder="https://iqc-api.example.com" autocomplete="url" :disabled="checking"/></label><p v-if="error" class="hosting-error" role="alert">{{t(error)}}</p><button type="button" :disabled="checking" @click="save">{{t(checking?'hosting.checking':'hosting.connect')}}</button></section></template>
