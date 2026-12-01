<script setup lang="ts">
import { ref,onMounted,onBeforeUnmount } from 'vue';
import { request } from '../api';
import { t } from '../i18n';
const props=defineProps<{id:string}>();const url=ref('');
onMounted(async()=>{try{url.value=URL.createObjectURL(await request<Blob>(`/attachments/${props.id}`,{blob:true}));}catch{}});
onBeforeUnmount(()=>{if(url.value)URL.revokeObjectURL(url.value);});
</script>
<template><a v-if="url" :href="url" target="_blank" rel="noopener"><img class="photo" :src="url" :alt="t('order.photos')"/></a></template>
