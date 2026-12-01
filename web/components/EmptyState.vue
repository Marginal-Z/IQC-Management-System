<script setup lang="ts">
import { Inbox } from 'lucide-vue-next';
import { t } from '../i18n';
withDefaults(defineProps<{title?:string;hint?:string}>(),{title:'empty.title',hint:'empty.subtitle'});
</script>
<template><div class="empty"><div class="empty-icon"><Inbox :size="25" stroke-width="1.4" /></div><h3>{{t(title)}}</h3><p>{{t(hint)}}</p><slot/></div></template>
