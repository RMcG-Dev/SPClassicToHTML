import { act } from '../../ui/helpers';

/** Let Fluent's DelayedRender (MessageBar, TextField errors) and pending promises complete. */
export async function settle(): Promise<void> {
  await act(async () => {
    await new Promise<void>((resolve) => setTimeout(resolve, 5));
  });
}
