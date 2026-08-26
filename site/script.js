const copyButton = document.querySelector("#copy-command");

copyButton?.addEventListener("click", async () => {
  const command = copyButton.dataset.command;
  if (!command) return;
  try {
    await navigator.clipboard.writeText(command);
    copyButton.textContent = "Copied";
  } catch {
    copyButton.textContent = "Select command";
  }
});
