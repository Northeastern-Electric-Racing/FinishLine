/*
 * This file is part of NER's FinishLine and licensed under GNU AGPLv3.
 * See the LICENSE file in the repository root folder for details.
 */

import { render, screen, fireEvent } from '../../test-support/test-utils';
import RetrospectiveToggle from '../../../pages/GanttPage/ProjectGanttChart/RetrospectiveToggle';

describe('RetrospectiveToggle', () => {
  it('labels the toggle with what it does', async () => {
    render(<RetrospectiveToggle checked={false} onChange={vi.fn()} />);

    fireEvent.mouseOver(screen.getByRole('checkbox', { name: 'Retrospective' }));

    expect(await screen.findByRole('tooltip')).toHaveTextContent('Retrospective');
  });

  it('shows the tooltip as a red label', async () => {
    render(<RetrospectiveToggle checked={false} onChange={vi.fn()} />);

    fireEvent.mouseOver(screen.getByRole('checkbox', { name: 'Retrospective' }));

    const tooltip = await screen.findByRole('tooltip');
    expect(tooltip.querySelector('.MuiTooltip-tooltip')).toHaveStyle({ backgroundColor: '#ef4345' });
    expect(tooltip.querySelector('.MuiTooltip-arrow')).toBeInTheDocument();
  });

  it('reports the new value when toggled', () => {
    const onChange = vi.fn();
    render(<RetrospectiveToggle checked={false} onChange={onChange} />);

    fireEvent.click(screen.getByRole('checkbox', { name: 'Retrospective' }));

    expect(onChange).toHaveBeenCalledWith(true);
  });

  it('explains why it is disabled', async () => {
    render(<RetrospectiveToggle checked={false} onChange={vi.fn()} disabled />);

    const toggle = screen.getByRole('checkbox', { name: 'Retrospective' });
    expect(toggle).toBeDisabled();

    // the tooltip listens on the wrapper, since a disabled input doesn't fire mouse events
    fireEvent.mouseOver(toggle.closest('span.MuiSwitch-root')!.parentElement!);

    expect(await screen.findByRole('tooltip')).toHaveTextContent('Save or cancel your unsaved edits to view Retro');
  });
});
