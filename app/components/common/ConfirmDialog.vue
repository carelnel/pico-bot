<script setup lang="ts">
/** The one "are you sure?" box, shown by confirmIt() from anywhere. */
const { question, answer } = useConfirm()
const open = computed({ get: () => Boolean(question.value), set: (o) => !o && answer(false) })
</script>

<template>
  <Dialog v-model:open="open">
    <DialogContent v-if="question" class="max-w-md" role="alertdialog">
      <DialogHeader>
        <DialogTitle>{{ question.title }}</DialogTitle>
        <DialogDescription :class="!question.text && 'sr-only'">{{ question.text || question.title }}</DialogDescription>
      </DialogHeader>
      <DialogFooter class="gap-2">
        <Button variant="ghost" @click="answer(false)">Cancel</Button>
        <Button :variant="question.danger ? 'destructive' : 'default'" @click="answer(true)">{{ question.yes ?? 'Go ahead' }}</Button>
      </DialogFooter>
    </DialogContent>
  </Dialog>
</template>
