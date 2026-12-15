// Based on recipe-steps from the course example. Group AC turned it into the steps of our tutorial,
// without AI tools: new name, new event and new button. The four steps are in first-version/index.html.
AFRAME.registerComponent('tutorial-steps', {
  schema: {
    hint: { type: 'selector' },
    steps: { type: 'array', default: ['Step one', 'Step two'] }, // no commas inside a step!
  },

  init() {
    this.index = 0;
    this.nextBtn = this.data.hint.querySelector('#tutorial-next');
    this.onNext = () => {
      if (this.index < this.data.steps.length - 1) {
        this.index++;
        this.render();
      } else {
        this.data.hint.components['hint-card'].hide(); // "Done"
        this.index = 0;
        this.render();
      }
    };
    this.el.addEventListener('tutorial-next', this.onNext);
    this.render();
  },

  render() {
    const { steps } = this.data;
    this.data.hint.setAttribute('hint-card', {
      title: `Step ${this.index + 1} / ${steps.length}`,
      text: steps[this.index],
    });
    const last = this.index === steps.length - 1;
    this.nextBtn.setAttribute('hint-button', 'label', last ? 'Done' : 'Next');
  },

  remove() {
    this.el.removeEventListener('tutorial-next', this.onNext);
  },
});
