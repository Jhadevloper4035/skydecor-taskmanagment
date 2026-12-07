import ComponentContainerCard from '@/components/ComponentContainerCard'

let valueBubble = ''
let valueSnow = ''
valueSnow = valueBubble = `<h3><span class="ql-size-large">Hello World!</span></h3>
    <p><br/></p>
    <h3>This is a simple editable area.</h3>
    <p><br/></p>
    <ul>
      <li>Select a text to reveal the toolbar.</li>
      <li>Edit rich document on-the-fly, so elastic!</li>
    </ul>
<p><br/></p>
<p>End of simple area</p>`

const SnowEditor = () => {
  return (
    <ComponentContainerCard
      id="quill-snow-editor"
      title="Snow Editor"
      description={
        <>
          Use <code>snow-editor</code> id to set snow editor.
        </>
      }>
      <textarea id="snow-editor" className="form-control" aria-label="Editor" defaultValue={valueSnow} />
    </ComponentContainerCard>
  )
}

const BubbleEditor = () => {
  return (
    <ComponentContainerCard
      id="quill-snow-editor"
      title="Snow Editor"
      description={
        <>
          Use <code>snow-editor</code> id to set snow editor.
        </>
      }>
      <div id="snow-editor" style={{ height: 300 }}>
        <textarea id="bubble-editor" className="form-control" aria-label="Editor" defaultValue={valueBubble} style={{ height: 300 }} />
      </div>
    </ComponentContainerCard>
  )
}
const AllEditors = () => {
  return (
    <>
      <SnowEditor />
      <BubbleEditor />
    </>
  )
}

export default AllEditors
